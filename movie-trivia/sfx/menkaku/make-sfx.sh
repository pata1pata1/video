#!/usr/bin/env bash
# メンズ覚醒クラブ（セット04）の効果音を作り直す（WAV は Git 管理外。Mac / Windows で同じ音になる）。
# 使い方：bash movie-trivia/sfx/menkaku/make-sfx.sh   （ffmpeg と node が必要）
# 2026-12-09 Claude が作成（ユーザー「効果音も入れてもいいからね」）。自作の生成音源（外部の音源なし）。
# 明るいレッスンの雰囲気（クイズのチャイム・正解・ランキング・切り替え）。驚かせる大きな音・不気味な音は作らない。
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
# クイズの問い：やわらかい2音のチャイム（ミ→ド）
g quiz-chime "0.6*sin(2*PI*659.3*t)*exp(-t*3)*lt(t,0.45)+0.6*sin(2*PI*523.3*(t-0.3))*exp(-(t-0.3)*2.5)*gte(t,0.3)+0.15*sin(2*PI*1318.5*t)*exp(-t*6)" 1.6 "lowpass=f=5000,aecho=0.5:0.4:90:0.25"
# 正解：上がる3音のきらきら（ド→ミ→ソ）
g answer-ding "0.5*(sin(2*PI*1046.5*t)*lt(t,0.12)+sin(2*PI*1318.5*t)*gte(t,0.09)*lt(t,0.24)+sin(2*PI*1568*t)*gte(t,0.18))*exp(-max(0,t-0.18)*3.2)" 1.4 "lowpass=f=7000,aecho=0.5:0.35:70:0.2"
# ランキング・数字：ぽんという軽い音
g pop-soft "0.9*sin(2*PI*(880-500*min(1,t*12))*t)*exp(-t*16)" 0.35 "lowpass=f=4000"
# 場面の切り替え：明るく短いシュッ
g whoosh-light "(random(0)*2-1)*sin(PI*t/0.55)" 0.55 "bandpass=f=2200:w=1800,highpass=f=600"
# 締め・おすすめ：やさしいベル
g bell-warm "0.45*(sin(2*PI*784*t)+0.5*sin(2*PI*1568*t)+0.25*sin(2*PI*2352*t))*exp(-t*1.8)" 2.2 "lowpass=f=6000,aecho=0.6:0.4:120:0.25"
