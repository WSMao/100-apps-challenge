import { useEffect, useState } from 'react';
import type { Preview } from '../../shared/api.ts';

/** One small picture: a cell of a sheet, by its row and column. */
export interface Picture {
  url: string;
  columns: number;
  rows: number;
  column: number;
  row: number;
}

export interface FilmStrip {
  /** At even intervals over the whole video. Null where there is none yet. */
  pictures: (Picture | null)[];
  secondsPerPicture: number;
  ratio: number;
}

/** Each is fetched from the site, so only this many. */
const taken = 16;
const width = 160;

function fromSheets({ sheets, secondsPerPicture, ratio }: NonNullable<Preview['film']>): FilmStrip {
  const pictures = sheets.flatMap(({ url, columns, rows, pictures }) =>
    Array.from({ length: pictures }, (_, n) => ({ url, columns, rows, column: n % columns, row: Math.floor(n / columns) })),
  );
  return { pictures, secondsPerPicture, ratio };
}

/** Takes pictures out of the file itself, in a player nobody sees. */
function takePictures(src: string, length: number, onStrip: (strip: FilmStrip) => void): () => void {
  const video = document.createElement('video');
  const canvas = document.createElement('canvas');
  const pictures: (Picture | null)[] = Array.from({ length: taken }, () => null);
  let index = 0;
  const go = () => (video.currentTime = ((index + 0.5) / taken) * length);
  video.muted = true;
  video.preload = 'auto';
  video.onloadedmetadata = () => {
    canvas.width = width;
    canvas.height = Math.max(1, Math.round((width * video.videoHeight) / (video.videoWidth || 1)));
    go();
  };
  video.onseeked = () => {
    canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height);
    pictures[index] = { url: canvas.toDataURL('image/jpeg', 0.6), columns: 1, rows: 1, column: 0, row: 0 };
    onStrip({ pictures: [...pictures], secondsPerPicture: length / taken, ratio: canvas.width / canvas.height });
    if (++index < taken) go();
    else stop();
  };
  const stop = () => {
    video.onloadedmetadata = video.onseeked = null;
    video.removeAttribute('src');
    video.load();
  };
  video.src = src;
  return stop;
}

/** The pictures along the timeline: the site's own, or taken out of the file. Null when there are none. */
export function useFilm({ film, relayPath }: Preview, length: number): FilmStrip | null {
  const [strip, setStrip] = useState<FilmStrip | null>(() => film && fromSheets(film));
  useEffect(() => {
    if (film || !relayPath || length === 0) return;
    return takePictures(relayPath, length, setStrip);
  }, [film, relayPath, length]);
  return strip;
}
