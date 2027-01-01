import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/** The Python that runs the installed yt-dlp, so the plugin meets the version the app uses. */
function ytDlpPython(): string | null {
  const found = spawnSync('which', ['yt-dlp'], { encoding: 'utf8' }).stdout.trim();
  if (!found) return null;
  const python = readFileSync(realpathSync(found), 'utf8').match(/^#!(\/\S*python\S*)\n/)?.[1];
  return python && spawnSync(python, ['-c', 'import yt_dlp']).status === 0 ? python : null;
}

const python = ytDlpPython();
const plugin = path.resolve('server/plugins/anymedia');

const pageWith = (...posts: object[]) =>
  `<html><script type="application/json" data-sjs>${JSON.stringify({ require: [[{ posts }]] })}</script></html>`;

function read(page: string, url = 'https://www.threads.com/@someone/post/ABC-1_x', stalls = 0) {
  const output = execFileSync(python!, [path.resolve('tests/support/readThreads.py'), plugin], {
    input: JSON.stringify({ page, url, stalls }),
    encoding: 'utf8',
    env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' },
  });
  return JSON.parse(output);
}

const manifest = `<MPD xmlns="urn:mpeg:dash:schema:mpd:2011" mediaPresentationDuration="PT4.5S"><Period>
<AdaptationSet contentType="video"><Representation id="v" mimeType="video/mp4" codecs="avc1.64001f" width="1080" height="1920" bandwidth="9"><BaseURL>https://cdn.test/v.mp4</BaseURL></Representation></AdaptationSet>
<AdaptationSet contentType="audio"><Representation id="a" mimeType="audio/mp4" codecs="mp4a.40.5" bandwidth="1"><BaseURL>https://cdn.test/a.mp4</BaseURL></Representation></AdaptationSet>
</Period></MPD>`;
const film = (name: string) => ({ video_versions: [{ url: `https://cdn.test/${name}.mp4`, width: 720, height: 1280 }], has_audio: true });
const post = { code: 'ABC-1_x', user: { username: 'someone' }, caption: { text: '\nFirst line\nSecond' } };

describe.skipIf(!python)('reading a Threads post', () => {
  it('finds the title, length and every quality', () => {
    const { reads, info } = read(pageWith({ code: 'OTHER', ...film('other') }, { ...post, ...film('own'), video_dash_manifest: manifest }));

    expect(reads).toBe(true);
    expect(info).toMatchObject({ id: 'ABC-1_x', title: 'First line', duration: 4.5, videos_in_post: 1 });
    expect(info.formats.map((f: { url: string; height?: number }) => [f.url, f.height])).toEqual(
      expect.arrayContaining([['https://cdn.test/own.mp4', 1280], ['https://cdn.test/v.mp4', 1920]]),
    );
  });

  it('takes the first video of several, and says how many there are', () => {
    const { info } = read(pageWith({ ...post, carousel_media: [{ video_versions: null }, film('one'), film('two')] }));

    expect(info.videos_in_post).toBe(2);
    expect(info.formats[0].url).toBe('https://cdn.test/one.mp4');
  });

  it('takes the video of a post that is quoted', () => {
    const quoting = { ...post, text_post_app_info: { share_info: { quoted_post: { code: 'Q', ...film('quoted') } } } };

    expect(read(pageWith(quoting)).info.formats[0].url).toBe('https://cdn.test/quoted.mp4');
  });

  it('tells a post without a video from one it cannot see', () => {
    expect(read(pageWith(post)).error).toContain('There is no video in this post');
    expect(read(pageWith({ code: 'OTHER', ...film('other') })).error).toContain('not available');
  });

  it('asks again when a connection stalls, but not forever', () => {
    const page = pageWith({ ...post, ...film('own') });
    const url = 'https://www.threads.com/t/ABC-1_x';

    expect(read(page, url, 2).info.id).toBe('ABC-1_x');
    expect(read(page, url, 3).error).toContain('timed out');
  });

  it.each(['https://www.threads.net/@someone/post/ABC-1_x?xmt=1', 'https://threads.com/t/ABC-1_x'])('reads %s', (url) => {
    expect(read(pageWith({ ...post, ...film('own') }), url).reads).toBe(true);
  });
});
