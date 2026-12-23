export const SEATS = [0, 1, 2, 3] as const
export type Seat = (typeof SEATS)[number]

/** 下家。 */
export function nextSeat(seat: Seat): Seat {
  return SEATS[(seat + 1) % 4]!
}
