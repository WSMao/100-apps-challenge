"""Teaches yt-dlp to read public posts on Threads, which it cannot by itself.

The page carries its posts as JSON in <script> elements, also for someone who is not logged in.
"""
import re
import xml.etree.ElementTree as ElementTree

from yt_dlp.extractor.common import InfoExtractor
from yt_dlp.networking import Request
from yt_dlp.networking.exceptions import HTTPError
from yt_dlp.utils import ExtractorError, int_or_none, parse_duration, traverse_obj, url_or_none


def _posts(value, code):
    """Every description of the post in the page's data. The same one comes up several times, more or less complete."""
    if isinstance(value, dict):
        if value.get('code') == code:
            yield value
        for child in value.values():
            yield from _posts(child, code)
    elif isinstance(value, list):
        for child in value:
            yield from _posts(child, code)


def _videos(post):
    """The videos of a post: its own, one of several pictures and videos, else what it shares."""
    own = [media for media in [post, *(post.get('carousel_media') or [])] if media.get('video_versions')]
    if own:
        return own
    shared = traverse_obj(post, ('text_post_app_info', (
        ('share_info', ('quoted_post', 'reposted_post')), 'linked_inline_media'), {dict}))
    return next((found for found in map(_videos, shared) if found), [])


class ThreadsIE(InfoExtractor):
    _VALID_URL = r'https?://(?:www\.)?threads\.(?:com|net)/(?:@[^/?#]+/post|t)/(?P<id>[\w-]+)'

    def _page(self, code):
        """The post's page. A connection to Threads now and then never opens, while the next one does at once."""
        request = Request(f'https://www.threads.com/t/{code}', extensions={'timeout': 8})
        for tries_left in (2, 1, 0):
            try:
                return self._download_webpage(request, code)
            except ExtractorError as error:
                if not tries_left or isinstance(error.cause, HTTPError):
                    raise

    def _real_extract(self, url):
        code = self._match_id(url)
        webpage = self._page(code)
        scripts = re.findall(r'<script[^>]+type="application/json"[^>]*>(.+?)</script>', webpage, re.DOTALL)
        found = [post for script in scripts if code in script
                 for post in _posts(self._parse_json(script, code, fatal=False), code)]
        if not found:
            raise ExtractorError('This post is not available without an account, or was removed', expected=True)
        post = max(found, key=len)
        videos = _videos(post)
        if not videos:
            raise ExtractorError('There is no video in this post', expected=True)
        video = videos[0]

        formats = [{
            'url': version['url'],
            'format_id': 'file',
            'ext': 'mp4',
            'width': int_or_none(version.get('width')),
            'height': int_or_none(version.get('height')),
            # Without sound it must not be taken for the best file with both.
            **({'acodec': 'none'} if video.get('has_audio') is False else {}),
        } for version in video['video_versions'][:1] if url_or_none(version.get('url'))]
        duration = None
        manifest = video.get('video_dash_manifest')
        if manifest:
            try:
                document = ElementTree.fromstring(manifest)
            except ElementTree.ParseError:
                self.report_warning('The list of qualities cannot be read')
            else:
                duration = parse_duration(document.get('mediaPresentationDuration'))
                formats.extend(self._parse_mpd_formats(document, mpd_id='dash'))

        user = traverse_obj(post, ('user', 'username', {str}))
        caption = traverse_obj(post, ('caption', 'text', {str})) or ''
        first_line = next((line.strip() for line in caption.splitlines() if line.strip()), None)
        return {
            'id': code,
            'title': first_line or f'Video by {user or "Threads"}',
            'description': caption or None,
            'uploader': user,
            'timestamp': int_or_none(post.get('taken_at')),
            'thumbnail': traverse_obj(video, ('image_versions2', 'candidates', 0, 'url', {url_or_none})),
            'duration': duration,
            'formats': formats,
            # Read by AnyMedia, which downloads one video of a post.
            'videos_in_post': len(videos),
        }
