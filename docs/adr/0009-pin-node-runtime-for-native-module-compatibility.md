# ADR-0009: Node.jsバージョンのピン留めとネイティブモジュール互換性

## Status

Accepted

## Date

2026-07-21

## Context

`better-sqlite3` はネイティブ拡張（`.node` バイナリ）を利用しており、ビルド時のNode.js ABI（`NODE_MODULE_VERSION`）と実行時のNode.jsバージョンが一致していないと、モジュールの読み込み自体に失敗する。この不一致が起きると、SQLiteを介するAPIはすべて `DATABASE_ERROR` で落ち、ユーザーには「データの読み込みに失敗しました」「確認状況の取得に失敗しました」のような汎用エラーとして表示される。原因がアプリケーションロジックの不具合であるかのように見えるため、都度の調査コストが高い。

2026-07-21のローカル環境調査で、次の事象を実際に確認した。

- アクティブな `node -v` が `v22.22.0`（`NODE_MODULE_VERSION 127` を要求）
- `node_modules/better-sqlite3/build/Release/better_sqlite3.node` は `NODE_MODULE_VERSION 141` でビルド済み
- この不一致により `/api/today` が500 (`DATABASE_ERROR`) を返し、`src/features/ux/services/attention-status-service.ts` 経由で「確認状況の取得に失敗しました。」がUIに表示された

この不一致が繰り返される背景として、リポジトリ内のドキュメント・CI設定自体が割れていることを確認した。

- `.nvmrc` と `package.json` の `engines.node` は `20.x` を指定
- しかし `docs/developer-guide/local-setup.md` には誤って「Node.js 22+」と記載されていた
- CIも統一されていない: `.github/workflows/ci.yml` / `security.yml` / `deploy.yml`（本番デプロイ） / `e2e.yml` は Node 20 を使用する一方、`check.yml`（typecheck/lint/test/buildを回す主要ゲート）と `openapi.yml` は Node 22 を使用している
- `ci.yml`（2026-05-15追加、Node20）と `check.yml`（2026-05-20追加、ほぼ同内容でNode22）は事実上重複したワークフローであり、後発の `check.yml` だけバージョンがずれた状態で残っている

## Decision

- ローカル開発・CI・本番デプロイで使用するNode.jsバージョンは `.nvmrc` / `package.json engines.node` の指定（`20.x`）を正とする。
- `node_modules` の新規インストールやネイティブモジュールの再ビルドを行う前に、必ず `nvm use`（または同等の方法）でバージョンを合わせることを開発フローの前提とする。
- ネイティブモジュール由来のエラー（`NODE_MODULE_VERSION` 不一致、DB系APIが `DATABASE_ERROR` で「読み込みに失敗」系のメッセージを返す事象）に遭遇した際の診断手順を `docs/local-environment.md` の「Common Issues」に明記する。
- 直接の誤情報源だった `docs/developer-guide/local-setup.md` の「Node.js 22+」記載を `.nvmrc` に合わせて修正する。

## Consequences

- ローカル開発者は `npm install` / `npm rebuild` の前に `nvm use` を行う必要がある。忘れた場合の症状（DB系APIが軒並み失敗する）と復旧手順がドキュメント化される。
- Node.jsバージョンを将来変更する場合は、`.nvmrc` ・`package.json engines` ・全CIワークフロー・本ADRを同時に更新する必要がある。
- 既知の残課題: 本ADR作成時点で `check.yml` と `openapi.yml` はNode 22のままであり、`20.x` への統一は別途の変更として残っている（本ADRでは変更していない）。

## Alternatives considered

- プロジェクト全体をNode 22.xに統一する: ローカルの実際のアクティブバージョンや `check.yml` / `openapi.yml` とは一致するが、本番デプロイ（`deploy.yml`）と大半のCIが20.xで確立されており、影響範囲の大きい別判断になるため今回は見送る。
- `better-sqlite3` をABIに依存しないWASM版SQLiteドライバなどに置き換える: ADR-0007のSQLite方針は維持しつつネイティブ依存を排除できるが、大規模な移行になるため本件のスコープ外とする。

## Security impact

なし。認証・所有権・秘密情報の扱いに変更はない。

## Privacy impact

なし。

## Operational impact

Node.jsバージョンの不一致はアプリケーションのバグに見えるが実際はビルド環境起因の障害であるため、本ADRと `docs/local-environment.md` を障害調査のRunbookとして参照できるようにする。CIワークフローのバージョン不整合（`check.yml` / `openapi.yml` のみNode22）は、将来的にビルド成果物の非互換を招くリスクとして残存している。

## Related issues

- Issue: なし（本セッションでのユーザー報告と調査から作成）

## References

- [docs/local-environment.md](../local-environment.md)
- [docs/developer-guide/local-setup.md](../developer-guide/local-setup.md)
- [.nvmrc](../../.nvmrc)
- [docs/adr/0007-sqlite-only.md](./0007-sqlite-only.md)
