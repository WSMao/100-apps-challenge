"""Runs the Threads plugin on a page given as JSON on stdin, without the network."""
import json
import sys

sys.path.insert(0, sys.argv[1])
from yt_dlp import YoutubeDL
from yt_dlp.networking.exceptions import TransportError
from yt_dlp.utils import ExtractorError
from yt_dlp_plugins.extractor.threads import ThreadsIE

given = json.load(sys.stdin)
site = ThreadsIE(YoutubeDL({'quiet': True, 'no_warnings': True}))
stalls = given['stalls']


def download(*args, **kwargs):
    global stalls
    if stalls:
        stalls -= 1
        raise ExtractorError('Unable to download webpage: timed out', cause=TransportError('timed out'))
    return given['page']


site._download_webpage = download
try:
    print(json.dumps({'reads': ThreadsIE.suitable(given['url']), 'info': site._real_extract(given['url'])}))
except ExtractorError as error:
    print(json.dumps({'error': error.orig_msg}))
