/**
 * Creative-Neuro Algorithmic Engine - the size placement assumes for an object
 * Path: src/engine/placement/objectSize.ts
 *
 * Its own width / height, else what the canvas measured, else the default node size (160 × 60).
 * Works on a node and on a creation payload alike.
 */
import type { Size } from '../../types/index.ts';

export const DEFAULT_OBJECT_SIZE: Size = { width: 160, height: 60 };

export function objectSize(object: { width?: number; height?: number; measured?: { width?: number; height?: number } }): Size {
  return {
    width: object.width ?? object.measured?.width ?? DEFAULT_OBJECT_SIZE.width,
    height: object.height ?? object.measured?.height ?? DEFAULT_OBJECT_SIZE.height,
  };
}
