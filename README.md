# 워드클라우드 라이브

참여 코드로 휴대폰에서 단어를 보내면 발표 화면에 실시간 워드클라우드가 그려지는 사이트입니다.

- 화면: GitHub Pages — https://rtdodo.github.io/wordcloud/
- 데이터: Cloudflare Workers + D1 (무료) — `src/worker.js`

## 주소
- `/wordcloud/` 첫 화면 (참여 코드 입력, 이벤트 만들기)
- `/wordcloud/123456` 참여 화면
- `/wordcloud/host/123456` 진행자 화면 (진행자 링크 필요)
- `/wordcloud/present/123456` 발표 화면

## 고친 뒤 배포
- 화면: `./build-gh.sh` 로 `docs/` 를 만든 뒤 커밋·푸시
- 서버: `wrangler deploy`
- DB 변경: `migrations/` 에 파일 추가 후 `wrangler d1 execute wordcloud-live --remote --file=migrations/…`

## 로컬 실행
`wrangler dev --port 8799` 후 http://localhost:8799 (화면과 API 를 같은 서버에서 냄)
