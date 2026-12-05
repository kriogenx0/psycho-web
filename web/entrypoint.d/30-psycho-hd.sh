#!/bin/sh
# Psycho: fetch the AI-upscaled level art for the Postal edition (made from
# the original game's data, so it is private like the data pack) and unpack
# it into the Postal data folder, served at /postal/data/hd/ behind the
# admin sign-in. Optional: without it the Display panel simply has no "Level art"
# choice.
#
#   PSYCHO_HD_URL  defaults to postal-hd.tar next to PSYCHO_DATA_URL;
#                  uses the same PSYCHO_DATA_REGION / KEY_ID / SECRET.
OUT=/usr/share/nginx/postal-data/hd
[ -n "$PSYCHO_PASSWORD$DPG_HANDOFF_SECRET" ] || exit 0
[ -n "$PSYCHO_DATA_URL$PSYCHO_HD_URL" ] || exit 0
URL=${PSYCHO_HD_URL:-$(dirname "$PSYCHO_DATA_URL")/postal-hd.tar}
TMP=/tmp/psycho-hd.tar
echo "psycho: downloading AI level art $(basename "$URL")"
if [ -n "$PSYCHO_DATA_KEY_ID" ]; then
    curl -fsS --retry 3 --aws-sigv4 "aws:amz:${PSYCHO_DATA_REGION:-us-east-1}:s3" \
         --user "$PSYCHO_DATA_KEY_ID:$PSYCHO_DATA_SECRET" -o "$TMP" "$URL" || FAILED=1
else
    curl -fsS --retry 3 -o "$TMP" "$URL" || FAILED=1
fi
if [ -n "$FAILED" ]; then
    echo "psycho: no AI level art available; serving the original art only"
    rm -f "$TMP"
    exit 0
fi
rm -rf "$OUT" && mkdir -p "$OUT" && tar -xf "$TMP" -C "$OUT" && rm -f "$TMP"
echo "psycho: AI level art ready ($(ls "$OUT" | wc -l) files)"
exit 0
