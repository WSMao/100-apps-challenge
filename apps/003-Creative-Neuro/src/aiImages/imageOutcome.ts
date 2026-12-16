/**
 * What every "do something with an AI image" flow can answer, and the words for it (spec #252). UI-free.
 * Path: src/aiImages/imageOutcome.ts
 */
import { AiProxyError } from '../ai/aiProxyClient.ts';
import { ImageRefusedError } from '../ai/image/types.ts';

/** The outcomes every flow shares; each flow adds its own success (`pending`, `added`). */
export type ImageOutcome =
  | { status: 'cancelled' }
  /** The Image is locked, gone or cannot be used: nothing was changed. */
  | { status: 'blocked'; message: string }
  /** `error`: an `AiProxyError`, an `ImageRefusedError`, or anything else that went wrong. */
  | { status: 'failed'; error: unknown };

/** The message of an Image that cannot be changed because of a Lock (`locked` is `imageLockReason`'s answer). */
export const lockedMessage = (locked: string): string => `${locked} (cannot change it)`;

/** The `blocked` outcome for a Lock. */
export const blockedByLock = (locked: string): ImageOutcome => ({ status: 'blocked', message: lockedMessage(locked) });

/** What the AI is told when an image could not be made (it relays this to the user). */
export function describeImageFailure(error: unknown): string {
  if (error instanceof ImageRefusedError) return 'image generation was refused or returned no image (the description may break the safety rules); suggest another description';
  if (error instanceof AiProxyError) return `image generation failed (${error.code}); the user may need to check the AI setup or try again later`;
  return 'image generation failed; try again later';
}
