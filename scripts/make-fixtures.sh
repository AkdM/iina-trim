#!/bin/sh
# Generates the test media used by tests/*.integration.test.js into tests/fixtures/.
set -eu
cd "$(dirname "$0")/../tests/fixtures" 2>/dev/null || { mkdir -p "$(dirname "$0")/../tests/fixtures"; cd "$(dirname "$0")/../tests/fixtures"; }
FF="ffmpeg -hide_banner -loglevel error -y"
V="testsrc2=size=640x360:rate=30:duration=10"
A1="sine=frequency=440:duration=10"
A2="sine=frequency=660:duration=10"
FONT=/System/Library/Fonts/Supplemental/Arial.ttf

printf '1\n00:00:01,000 --> 00:00:08,000\nBonjour\n' > sub-fr.srt
printf '1\n00:00:01,000 --> 00:00:08,000\nHello\n' > sub-en.srt
printf ';FFMETADATA1\n[CHAPTER]\nTIMEBASE=1/1000\nSTART=0\nEND=5000\ntitle=One\n[CHAPTER]\nTIMEBASE=1/1000\nSTART=5000\nEND=10000\ntitle=Two\n' > chapters.txt

# H.264 + AAC + mov_text subtitle (fra)
$FF -f lavfi -i "$V" -f lavfi -i "$A1" -i sub-fr.srt -map 0 -map 1 -map 2 \
  -c:v libx264 -pix_fmt yuv420p -g 60 -c:a aac -c:s mov_text -metadata:s:s:0 language=fra h264.mp4

# MKV: H.264 + 2 audio (eng, jpn) + 2 SRT subs + font attachment + chapters
$FF -f lavfi -i "$V" -f lavfi -i "$A1" -f lavfi -i "$A2" -i sub-en.srt -i sub-fr.srt -i chapters.txt \
  -map 0 -map 1 -map 2 -map 3 -map 4 -map_metadata 5 -map_chapters 5 \
  -c:v libx264 -pix_fmt yuv420p -g 60 -c:a aac -c:s srt \
  -metadata:s:a:0 language=eng -metadata:s:a:1 language=jpn \
  -metadata:s:s:0 language=eng -metadata:s:s:1 language=fra \
  -attach "$FONT" -metadata:s:t mimetype=font/ttf multi.mkv

# VP9 + Opus WebM
$FF -f lavfi -i "$V" -f lavfi -i "$A1" -c:v libvpx-vp9 -deadline realtime -cpu-used 8 -b:v 500k -c:a libopus vp9.webm

# HDR10 HEVC Main10 MOV
$FF -f lavfi -i "$V" -f lavfi -i "$A1" \
  -vf "format=yuv420p10le,setparams=color_primaries=bt2020:color_trc=smpte2084:colorspace=bt2020nc" \
  -c:v libx265 -x265-params log-level=error:colorprim=bt2020:transfer=smpte2084:colormatrix=bt2020nc \
  -tag:v hvc1 -c:a aac hdr10.mov

# H.264 + AAC + PNG cover art (attached picture)
$FF -f lavfi -i "color=red:size=200x200" -frames:v 1 cover.png
$FF -f lavfi -i "$V" -f lavfi -i "$A1" -i cover.png -map 0 -map 1 -map 2 \
  -c:v:0 libx264 -pix_fmt:v:0 yuv420p -g 60 -c:v:1 png -disposition:v:1 attached_pic -c:a aac cover.mp4

# H.264 + AAC + timecode data track
$FF -f lavfi -i "$V" -f lavfi -i "$A1" -c:v libx264 -pix_fmt yuv420p -c:a aac -timecode 00:00:00:00 with-data.mov

rm -f sub-fr.srt sub-en.srt chapters.txt cover.png
ls -1
