#!/bin/zsh
# Makes every picture of the site: zsh make.sh <folder for the large files> [samples] [size in percent]. See README.md.
set -e
here=${0:a:h}; out=${1:?where to put the large files}; samples=${2:-64}; percent=${3:-100}; mkdir -p $out
blender=${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}
one() {
  local name=$1 scene=$2 light=$3 w=${4%x*} h=${4#*x}
  [[ -s $out/$name.png ]] || nice -n 5 $blender -b --factory-startup -P $here/model.py -- $out/$name.png --scene $scene --light $light --size $((w * percent / 100))x$((h * percent / 100)) --samples $samples ${@:5} > $out/$name.log 2>&1
  echo "$name $(grep -o 'Error.*' $out/$name.log | head -1)"
}
jobs=()
for light in day night; do
  jobs+=("start-$light start $light 2560x1530" "start-$light-plain start-plain $light 2560x1530")
  jobs+=("start-tall-$light start $light 1170x960 --tall" "start-tall-$light-plain start-plain $light 1170x960 --tall")
  for scene in draw fill run why fix back; do jobs+=("order-$scene-$light order-$scene $light 1400x1600"); done
  for scene in steps fork default several together each loop ask inside again aside stream; do jobs+=("$scene-$light $scene $light 1200x800"); done
  jobs+=("one-$light one $light 1200x900")
done
# two at a time: each one needs a few gigabytes
for a b in $jobs; do one ${=a} & one ${=b} & wait; done
