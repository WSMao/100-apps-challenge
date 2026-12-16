import Foundation
import XCTest
@testable import DelphinCore

final class FSRSSchedulerTests: XCTestCase {
    private let fixedDate = Date(timeIntervalSince1970: 1_700_000_000) // 2023-11-14T22:13:20Z

    func testNewCardSchedulingProducesDeterministicOrderedIntervalsForAllRatings() {
        let scheduler = FSRSScheduler()
        let newCard = FSRSCardState.new(at: fixedDate)

        let again = scheduler.schedule(card: newCard, rating: .again, now: fixedDate)
        let hard = scheduler.schedule(card: newCard, rating: .hard, now: fixedDate)
        let good = scheduler.schedule(card: newCard, rating: .good, now: fixedDate)
        let easy = scheduler.schedule(card: newCard, rating: .easy, now: fixedDate)

        // Strict ordering of next review dates
        XCTAssertLessThan(again.nextState.dueAt, hard.nextState.dueAt)
        XCTAssertLessThan(hard.nextState.dueAt, good.nextState.dueAt)
        XCTAssertLessThan(good.nextState.dueAt, easy.nextState.dueAt)

        // State transitions for a brand-new card
        XCTAssertEqual(again.nextState.state, .learning)
        XCTAssertEqual(hard.nextState.state, .learning)
        XCTAssertEqual(good.nextState.state, .review)
        XCTAssertEqual(easy.nextState.state, .review)

        // Reps and timestamps
        for result in [again, hard, good, easy] {
            XCTAssertEqual(result.nextState.reps, 1)
            XCTAssertEqual(result.nextState.lapses, 0)
            XCTAssertEqual(result.nextState.lastReviewedAt, fixedDate)
            XCTAssertEqual(result.elapsedDays, 0, accuracy: 1e-9)
        }

        // Initial stability increases with rating; initial difficulty decreases with rating
        XCTAssertLessThan(again.nextState.stability, hard.nextState.stability)
        XCTAssertLessThan(hard.nextState.stability, good.nextState.stability)
        XCTAssertLessThan(good.nextState.stability, easy.nextState.stability)

        XCTAssertGreaterThan(again.nextState.difficulty, hard.nextState.difficulty)
        XCTAssertGreaterThan(hard.nextState.difficulty, good.nextState.difficulty)
        XCTAssertGreaterThan(good.nextState.difficulty, easy.nextState.difficulty)

        // Difficulty stays bounded in [1, 10]
        for result in [again, hard, good, easy] {
            XCTAssertGreaterThanOrEqual(result.nextState.difficulty, 1.0)
            XCTAssertLessThanOrEqual(result.nextState.difficulty, 10.0)
        }

        // Exact determinism on repeated invocation
        let goodRepeat = scheduler.schedule(card: newCard, rating: .good, now: fixedDate)
        XCTAssertEqual(good, goodRepeat)
    }

    func testConsecutiveGoodReviewsGrowStabilityAndIntervals() {
        let scheduler = FSRSScheduler()
        var state = FSRSCardState.new(at: fixedDate)
        var currentDate = fixedDate

        var previousStability = 0.0
        var previousInterval = 0.0

        for rep in 1...4 {
            let result = scheduler.schedule(card: state, rating: .good, now: currentDate)
            XCTAssertEqual(result.nextState.state, .review)
            XCTAssertEqual(result.nextState.reps, rep)
            XCTAssertEqual(result.nextState.lapses, 0)
            XCTAssertGreaterThan(result.nextState.stability, previousStability)
            XCTAssertGreaterThan(result.scheduledDays, previousInterval)

            previousStability = result.nextState.stability
            previousInterval = result.scheduledDays
            state = result.nextState
            currentDate = result.nextState.dueAt
        }
    }

    func testLapseOnReviewCardIncrementsLapsesReducesStabilityAndRecoversOnGood() {
        let scheduler = FSRSScheduler()
        let first = scheduler.schedule(card: .new(at: fixedDate), rating: .good, now: fixedDate)
        let secondDate = first.nextState.dueAt
        let second = scheduler.schedule(card: first.nextState, rating: .good, now: secondDate)

        // Now user forgets on the 3rd review
        let lapseDate = second.nextState.dueAt
        let lapsed = scheduler.schedule(card: second.nextState, rating: .again, now: lapseDate)

        XCTAssertEqual(lapsed.nextState.state, .relearning)
        XCTAssertEqual(lapsed.nextState.lapses, 1)
        XCTAssertEqual(lapsed.nextState.reps, 3)
        XCTAssertLessThan(lapsed.nextState.stability, second.nextState.stability)
        XCTAssertGreaterThan(lapsed.nextState.difficulty, second.nextState.difficulty)
        XCTAssertLessThan(lapsed.scheduledDays, 1.0)

        // User recalls during relearning -> graduates back to .review
        let recoveryDate = lapsed.nextState.dueAt
        let recovered = scheduler.schedule(card: lapsed.nextState, rating: .good, now: recoveryDate)
        XCTAssertEqual(recovered.nextState.state, .review)
        XCTAssertEqual(recovered.nextState.lapses, 1)
        XCTAssertEqual(recovered.nextState.reps, 4)
        XCTAssertGreaterThanOrEqual(recovered.scheduledDays, 1.0)
    }

    func testPreviewAllRatingsMatchesScheduleAndRespectsOrderingAndMaxInterval() {
        let customParams = FSRSParameters(
            weights: FSRSParameters.default.weights,
            requestRetention: 0.9,
            maximumInterval: 30
        )
        let scheduler = FSRSScheduler(parameters: customParams)

        let matureCard = FSRSCardState(
            stability: 120.0,
            difficulty: 3.0,
            reps: 8,
            lapses: 0,
            state: .review,
            dueAt: fixedDate,
            lastReviewedAt: fixedDate.addingTimeInterval(-120 * 86_400)
        )

        let previews = scheduler.previewAllRatings(card: matureCard, now: fixedDate)
        XCTAssertEqual(previews.count, 4)
        for rating in FSRSRating.allCases {
            XCTAssertEqual(previews[rating], scheduler.schedule(card: matureCard, rating: rating, now: fixedDate))
        }

        // Clamped by maximumInterval = 30
        XCTAssertLessThanOrEqual(previews[.good]!.scheduledDays, 30.0)
        XCTAssertLessThanOrEqual(previews[.easy]!.scheduledDays, 30.0)
        XCTAssertLessThan(previews[.again]!.nextState.dueAt, previews[.hard]!.nextState.dueAt)
    }
}
