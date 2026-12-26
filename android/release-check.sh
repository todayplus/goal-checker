#!/bin/bash
# 웹앱 주소에서 받은 live.apk를 설치하고 첫 화면의 글자를 확인한다.
set -e
adb install live.apk
adb shell am start -W -n io.github.todayplus.goalchecker/.MainActivity
for i in $(seq 20); do
  sleep 3
  adb shell uiautomator dump /sdcard/u.xml >/dev/null 2>&1 || continue
  if adb shell cat /sdcard/u.xml | grep -q '첫 목표를 골라 보세요'; then echo 'PASS 설치 파일이 실제 주소로 열림'; exit 0; fi
done
adb shell cat /sdcard/u.xml | grep -o 'text="[^"]*"' | head -40
echo 'FAIL 첫 화면이 나오지 않음'; exit 1
