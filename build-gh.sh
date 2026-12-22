#!/bin/sh
# GitHub Pages 용 화면 파일을 docs/ 에 만듦 (rtdodo.github.io/wordcloud/)
set -e
cd "$(dirname "$0")"
BASE=/wordcloud/
API=https://wordcloud-live.kdohi3328.workers.dev
rm -rf docs && mkdir docs
cp public/app.js public/style.css docs/
sed -e "s#href=\"/style.css\"#href=\"${BASE}style.css\"#" \
    -e "s#src=\"/config.js\"#src=\"${BASE}config.js\"#" \
    -e "s#src=\"/app.js\"#src=\"${BASE}app.js\"#" public/index.html > docs/index.html
cp docs/index.html docs/404.html   # /wordcloud/123456 같은 주소도 같은 화면으로
printf "window.WC_CONFIG = { base: '%s', api: '%s' };\n" "$BASE" "$API" > docs/config.js
touch docs/.nojekyll
echo "docs/ 준비 완료"
