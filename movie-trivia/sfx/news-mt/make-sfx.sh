#!/usr/bin/env bash
# ニュースMT の効果音を作り直す（WAV は Git 管理外。Mac / Windows で同じ音になる）。
# 使い方：bash movie-trivia/sfx/news-mt/make-sfx.sh   （ffmpeg と node が必要）
# 2026-12-05 Claude が作成。自作の生成音源（外部の音源なし）。音量の既定は sfx.json の gainDb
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
g boom-low "0.9*sin(2*PI*(45+30*exp(-t*12))*t)*exp(-t*2.2)+0.25*(random(0)*2-1)*exp(-t*30)" 2.5 "lowpass=f=900"
g swell-rise "(0.5*(random(0)*2-1)+0.5*sin(2*PI*(60+80*t/2)*t))*pow(t/2,2.2)" 2 "lowpass=f=2500,highpass=f=40,afade=t=out:st=1.92:d=0.08"
g heartbeat "0.9*sin(2*PI*55*t)*(exp(-pow((t-0.05)*28,2))+0.7*exp(-pow((t-0.33)*28,2)))" 1.0 "lowpass=f=300"
g whoosh-dark "(random(0)*2-1)*sin(PI*t/0.9)" 0.9 "bandpass=f=500:w=400,lowpass=f=1500"
g sting-dissonant "0.3*(sin(2*PI*220*t)+sin(2*PI*233.1*t)+sin(2*PI*311.1*t)+0.6*sin(2*PI*110*t))*exp(-t*1.1)*(0.75+0.25*sin(2*PI*6*t))" 3 "lowpass=f=3000,aecho=0.6:0.5:120|260:0.3|0.2"
g drone-eerie "0.35*(sin(2*PI*65*t)+sin(2*PI*69.3*t)+0.5*sin(2*PI*130*t+2*sin(2*PI*0.7*t)))*min(1,t/0.6)*min(1,(4-t)/1.2)" 4 "lowpass=f=700"
