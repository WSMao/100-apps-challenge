import Foundation

/// 4-grade review rating for the FSRS spaced-repetition algorithm.
public enum FSRSRating: Int, Codable, Sendable, CaseIterable, Equatable, Hashable {
    case again = 1
    case hard = 2
    case good = 3
    case easy = 4
}

/// Lifecycle state of a flashcard in the FSRS scheduler.
public enum FSRSState: String, Codable, Sendable, CaseIterable, Equatable, Hashable {
    case new
    case learning
    case review
    case relearning
}

/// Value-type snapshot of a flashcard's FSRS memory state.
public struct FSRSCardState: Codable, Sendable, Equatable, Hashable {
    public var stability: Double
    public var difficulty: Double
    public var reps: Int
    public var lapses: Int
    public var state: FSRSState
    public var dueAt: Date
    public var lastReviewedAt: Date?

    public init(
        stability: Double = 0,
        difficulty: Double = 0,
        reps: Int = 0,
        lapses: Int = 0,
        state: FSRSState = .new,
        dueAt: Date,
        lastReviewedAt: Date? = nil
    ) {
        self.stability = stability
        self.difficulty = difficulty
        self.reps = reps
        self.lapses = lapses
        self.state = state
        self.dueAt = dueAt
        self.lastReviewedAt = lastReviewedAt
    }

    public static func new(at now: Date) -> FSRSCardState {
        FSRSCardState(
            stability: 0,
            difficulty: 0,
            reps: 0,
            lapses: 0,
            state: .new,
            dueAt: now,
            lastReviewedAt: nil
        )
    }
}

/// Output of a single FSRS scheduling step.
public struct FSRSScheduleResult: Sendable, Equatable {
    public let nextState: FSRSCardState
    public let scheduledDays: Double
    public let elapsedDays: Double
    public let retrievability: Double

    public init(
        nextState: FSRSCardState,
        scheduledDays: Double,
        elapsedDays: Double,
        retrievability: Double
    ) {
        self.nextState = nextState
        self.scheduledDays = scheduledDays
        self.elapsedDays = elapsedDays
        self.retrievability = retrievability
    }
}

/// Tunable FSRS-4.5 parameters.
public struct FSRSParameters: Codable, Sendable, Equatable {
    public let weights: [Double]
    public let requestRetention: Double
    public let maximumInterval: Double

    /// Standard FSRS-4.5 default parameter set (17 weights, 90% target retention).
    public static let `default` = FSRSParameters(
        weights: [
            0.4, 0.6, 2.4, 5.8,
            4.93, 0.94, 0.86, 0.01,
            1.49, 0.14, 0.94, 2.18,
            0.05, 0.34, 1.26, 0.29, 2.61
        ],
        requestRetention: 0.9,
        maximumInterval: 36500
    )

    public init(
        weights: [Double],
        requestRetention: Double = 0.9,
        maximumInterval: Double = 36500
    ) {
        precondition(weights.count >= 17, "FSRS-4.5 requires 17 weights.")
        precondition(requestRetention > 0 && requestRetention < 1, "requestRetention must be in (0, 1).")
        precondition(maximumInterval >= 1, "maximumInterval must be at least 1 day.")
        self.weights = weights
        self.requestRetention = requestRetention
        self.maximumInterval = maximumInterval
    }
}

/// Pure, deterministic FSRS (Free Spaced Repetition Scheduler) engine.
public struct FSRSScheduler: Sendable {
    private static let decay: Double = -0.5
    private static let factor: Double = 19.0 / 81.0
    private static let secondsPerDay: TimeInterval = 86_400

    public let parameters: FSRSParameters

    public init(parameters: FSRSParameters = .default) {
        self.parameters = parameters
    }

    /// Computes the next FSRS card state for a given `rating` at `now`.
    public func schedule(
        card: FSRSCardState,
        rating: FSRSRating,
        now: Date
    ) -> FSRSScheduleResult {
        switch card.state {
        case .new:
            return scheduleNewCard(card: card, rating: rating, now: now)
        case .learning, .relearning, .review:
            return scheduleExistingCard(card: card, rating: rating, now: now)
        }
    }

    /// Previews scheduling outcomes for all 4 ratings without mutating state.
    public func previewAllRatings(
        card: FSRSCardState,
        now: Date
    ) -> [FSRSRating: FSRSScheduleResult] {
        var previews: [FSRSRating: FSRSScheduleResult] = [:]
        for rating in FSRSRating.allCases {
            previews[rating] = schedule(card: card, rating: rating, now: now)
        }
        return previews
    }

    // MARK: - Scheduling Paths

    private func scheduleNewCard(
        card: FSRSCardState,
        rating: FSRSRating,
        now: Date
    ) -> FSRSScheduleResult {
        let stability = initialStability(for: rating)
        let difficulty = initialDifficulty(for: rating)

        let nextStateKind: FSRSState
        let scheduledDays: Double

        switch rating {
        case .again:
            nextStateKind = .learning
            scheduledDays = 1.0 / 1440.0 // 1 minute
        case .hard:
            nextStateKind = .learning
            scheduledDays = 10.0 / 1440.0 // 10 minutes
        case .good:
            nextStateKind = .review
            scheduledDays = nextIntervalDays(stability: stability)
        case .easy:
            nextStateKind = .review
            let goodDays = nextIntervalDays(stability: initialStability(for: .good))
            scheduledDays = min(parameters.maximumInterval, max(goodDays + 1.0, nextIntervalDays(stability: stability)))
        }

        let dueAt = now.addingTimeInterval(scheduledDays * Self.secondsPerDay)
        let next = FSRSCardState(
            stability: stability,
            difficulty: difficulty,
            reps: card.reps + 1,
            lapses: card.lapses,
            state: nextStateKind,
            dueAt: dueAt,
            lastReviewedAt: now
        )
        return FSRSScheduleResult(
            nextState: next,
            scheduledDays: scheduledDays,
            elapsedDays: 0,
            retrievability: 1.0
        )
    }

    private func scheduleExistingCard(
        card: FSRSCardState,
        rating: FSRSRating,
        now: Date
    ) -> FSRSScheduleResult {
        let elapsedDays: Double
        if let lastReviewedAt = card.lastReviewedAt {
            elapsedDays = max(0, now.timeIntervalSince(lastReviewedAt) / Self.secondsPerDay)
        } else {
            elapsedDays = 0
        }

        let currentStability = max(card.stability, 0.1)
        let currentDifficulty = clampDifficulty(card.difficulty == 0 ? initialDifficulty(for: .good) : card.difficulty)
        let retrievability = forgettingCurve(elapsedDays: elapsedDays, stability: currentStability)
        let nextDifficulty = nextDifficulty(current: currentDifficulty, rating: rating)

        let nextStability: Double
        let nextStateKind: FSRSState
        let scheduledDays: Double
        var nextLapses = card.lapses

        if card.state == .learning || card.state == .relearning {
            switch rating {
            case .again:
                nextStability = nextForgetStability(difficulty: nextDifficulty, stability: currentStability, retrievability: retrievability)
                nextStateKind = card.state
                scheduledDays = 1.0 / 1440.0 // 1 minute
            case .hard:
                nextStability = nextRecallStability(difficulty: nextDifficulty, stability: currentStability, retrievability: retrievability, rating: .hard)
                nextStateKind = card.state
                scheduledDays = 10.0 / 1440.0 // 10 minutes
            case .good:
                nextStability = nextRecallStability(difficulty: nextDifficulty, stability: currentStability, retrievability: retrievability, rating: .good)
                nextStateKind = .review
                scheduledDays = nextIntervalDays(stability: nextStability)
            case .easy:
                let goodS = nextRecallStability(difficulty: nextDifficulty, stability: currentStability, retrievability: retrievability, rating: .good)
                let easyS = nextRecallStability(difficulty: nextDifficulty, stability: currentStability, retrievability: retrievability, rating: .easy)
                nextStability = easyS
                nextStateKind = .review
                scheduledDays = min(parameters.maximumInterval, max(nextIntervalDays(stability: goodS) + 1.0, nextIntervalDays(stability: easyS)))
            }
        } else {
            // .review state
            let hardS = nextRecallStability(difficulty: nextDifficulty, stability: currentStability, retrievability: retrievability, rating: .hard)
            let goodS = nextRecallStability(difficulty: nextDifficulty, stability: currentStability, retrievability: retrievability, rating: .good)
            let easyS = nextRecallStability(difficulty: nextDifficulty, stability: currentStability, retrievability: retrievability, rating: .easy)

            let hardDays = nextIntervalDays(stability: hardS)
            let goodDays = max(hardDays, nextIntervalDays(stability: goodS))
            let easyDays = min(parameters.maximumInterval, max(goodDays + 1.0, nextIntervalDays(stability: easyS)))

            switch rating {
            case .again:
                nextLapses += 1
                nextStability = nextForgetStability(difficulty: nextDifficulty, stability: currentStability, retrievability: retrievability)
                nextStateKind = .relearning
                scheduledDays = 5.0 / 1440.0 // 5 minutes
            case .hard:
                nextStability = hardS
                nextStateKind = .review
                scheduledDays = hardDays
            case .good:
                nextStability = goodS
                nextStateKind = .review
                scheduledDays = goodDays
            case .easy:
                nextStability = easyS
                nextStateKind = .review
                scheduledDays = easyDays
            }
        }

        let dueAt = now.addingTimeInterval(scheduledDays * Self.secondsPerDay)
        let next = FSRSCardState(
            stability: nextStability,
            difficulty: nextDifficulty,
            reps: card.reps + 1,
            lapses: nextLapses,
            state: nextStateKind,
            dueAt: dueAt,
            lastReviewedAt: now
        )

        return FSRSScheduleResult(
            nextState: next,
            scheduledDays: scheduledDays,
            elapsedDays: elapsedDays,
            retrievability: retrievability
        )
    }

    // MARK: - FSRS-4.5 Math

    private func initialStability(for rating: FSRSRating) -> Double {
        max(0.1, parameters.weights[rating.rawValue - 1])
    }

    private func initialDifficulty(for rating: FSRSRating) -> Double {
        let w = parameters.weights
        let raw = w[4] - Double(rating.rawValue - 3) * w[5]
        return clampDifficulty(raw)
    }

    private func nextDifficulty(current: Double, rating: FSRSRating) -> Double {
        let w = parameters.weights
        let delta = -w[6] * Double(rating.rawValue - 3)
        let meanReverted = w[7] * initialDifficulty(for: .good) + (1.0 - w[7]) * (current + delta)
        return clampDifficulty(meanReverted)
    }

    private func forgettingCurve(elapsedDays: Double, stability: Double) -> Double {
        pow(1.0 + Self.factor * elapsedDays / stability, Self.decay)
    }

    private func nextIntervalDays(stability: Double) -> Double {
        let raw = (stability / Self.factor) * (pow(parameters.requestRetention, 1.0 / Self.decay) - 1.0)
        return min(max(1.0, raw.rounded()), parameters.maximumInterval)
    }

    private func nextRecallStability(
        difficulty: Double,
        stability: Double,
        retrievability: Double,
        rating: FSRSRating
    ) -> Double {
        let w = parameters.weights
        let hardPenalty = rating == .hard ? w[15] : 1.0
        let easyBonus = rating == .easy ? w[16] : 1.0
        let growth = exp(w[8])
            * (11.0 - difficulty)
            * pow(stability, -w[9])
            * (exp((1.0 - retrievability) * w[10]) - 1.0)
            * hardPenalty
            * easyBonus
        return max(0.1, stability * (growth + 1.0))
    }

    private func nextForgetStability(
        difficulty: Double,
        stability: Double,
        retrievability: Double
    ) -> Double {
        let w = parameters.weights
        let postLapse = w[11]
            * pow(difficulty, -w[12])
            * (pow(stability + 1.0, w[13]) - 1.0)
            * exp((1.0 - retrievability) * w[14])
        return max(0.1, min(stability, postLapse))
    }

    private func clampDifficulty(_ value: Double) -> Double {
        min(max(value, 1.0), 10.0)
    }
}
