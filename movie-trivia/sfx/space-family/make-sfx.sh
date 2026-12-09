#!/usr/bin/env bash
# スペースファミリー（セット05）の効果音を作り直す（WAV は Git 管理外。Mac / Windows で同じ音になる）。
# 使い方：bash movie-trivia/sfx/space-family/make-sfx.sh   （ffmpeg と node が必要）
# 2026-12-09 Claude が作成（ユーザー「あと効果音も入れてもいいからね」）。自作の生成音源（外部の音源なし）。
# 宇宙・星のやわらかい雰囲気（きらめき・水の玉・章の切り替え）。驚かせる大きな音・暴力的な音は作らない。他のセットに使わない。
set -euo pipefail
cd "$(dirname "$0")"
SR=48000
g() {
  ffmpeg -loglevel error -y -f lavfi -i "aevalsrc='$2':s=$SR:d=$3" -af "$4,aformat=channel_layouts=stereo" -c:a pcm_s16le "raw-$1.wav"
  m=$(ffmpeg -hide_banner -i "raw-$1.wav" -af volumedetect -f null - 2>&1 | grep max_volume | awk '{print $5}')
  ffmpeg -loglevel error -y -i "raw-$1.wav" -af "volume=$(node -e "console.log((-3-($m)).toFixed(1))")dB" -c:a pcm_s16le "$1.wav"
  rm "raw-$1.wav"
  echo "$1.wav"
}
# 章の始まり：星がきらっと光るような高い3音（ソ→シ→レ、やわらかい残響）
g star-twinkle "0.4*(sin(2*PI*1568*t)*lt(t,0.14)+sin(2*PI*1975.5*t)*gte(t,0.1)*lt(t,0.26)+sin(2*PI*2349.3*t)*gte(t,0.2))*exp(-max(0,t-0.2)*2.6)" 1.8 "lowpass=f=6500,aecho=0.6:0.5:140|260:0.3|0.2"
# 水の玉：ぽわんと浮かぶ泡の音（上がる音程）
g bubble "0.9*sin(2*PI*(300+900*min(1,t*7))*t)*exp(-t*10)" 0.45 "lowpass=f=3500,aecho=0.5:0.3:60:0.2"
# 意外な答え：低めのやさしいベル（宇宙の広がり）
g reveal-bell "0.45*(sin(2*PI*523.3*t)+0.5*sin(2*PI*1046.5*t)+0.2*sin(2*PI*1569.8*t))*exp(-t*1.4)" 2.6 "lowpass=f=5000,aecho=0.6:0.5:180|320:0.3|0.2"
# 場面の切り替え：遠くを通り過ぎる風のようなシュー
g drift "(random(0)*2-1)*sin(PI*t/0.9)" 0.9 "bandpass=f=900:w=700,lowpass=f=2500"
