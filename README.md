# vebien

Design shop signs, banners and posters at their real size, in the browser, on a phone or a laptop. The interface is Vietnamese; `vebien` is a working title (`web/src/appName.ts`).

> Thiết kế biển hiệu, băng rôn, áp phích đúng kích thước thật và xuất tệp gửi xưởng.

## Status

Under construction. The editor, colour check and export work on the device; sign-in and sync work against a local backend. AI suggestions are built and tested against a stand-in provider only. Nothing is published.

## Layout

| Folder | Contents |
|---|---|
| `web/src/` | React + Vite app. `storage/` is the device's database, `sync/` keeps it in step with the account |
| `web/server/`, `web/functions/` | The API on Cloudflare Pages Functions. Database migrations are in `web/migrations/` |
| `docs/` | [Security rules](docs/SECURITY.md) (read before writing code), [asset licences](docs/ASSETS.md), [legal sources](docs/LEGAL.md) |

## Development

Needs Node 22.19+ and yarn. In `web/`:

```sh
yarn                # install
yarn dev            # http://localhost:5173
yarn test           # unit tests
yarn build          # type check and production build
yarn e2e            # browser checks on the build; needs Playwright's Chromium or CHROMIUM_PATH
yarn e2e:sync       # two browsers with one account against the local API
yarn e2e:ai         # AI features against a stand-in provider; needs a connection for the bot check
yarn db:local       # apply the database migrations to a local copy
yarn dev:api        # the API on port 8788, used by `yarn dev`; run `yarn build` once before
```

### Sign-in on your computer

1. In [Google Cloud Console](https://console.cloud.google.com/auth/clients), create an OAuth client of type *Web application* with the JavaScript origins `http://localhost` and `http://localhost:5173`. No redirect URI and no client secret are needed.
2. Copy `web/.dev.vars.example` to `web/.dev.vars` and enter the client id.
3. Run `yarn dev:api` and `yarn dev` side by side and open <http://localhost:5173/tai-khoan>.
