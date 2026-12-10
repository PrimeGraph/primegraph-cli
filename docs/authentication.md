# Authentication

## Signing in

```sh
primegraph auth sign-in
```

The CLI signs in with the OAuth flow the MCP server offers every client:

1. It reads the server's OAuth discovery documents from the host.
2. It registers itself as a client at the server's `/register`.
3. It starts a listener on `http://127.0.0.1:<free port>/callback` and opens the browser at the
   authorization page with a PKCE (S256) challenge and that callback as the redirect.
4. You sign in in the browser as you do in the editor. The browser is sent back to the listener
   with an authorization code.
5. The CLI exchanges the code at the server's `/token` for an access token and a refresh token
   and stores them.

The listener waits five minutes for the browser.

### Without a browser on this machine

```sh
primegraph auth sign-in --no-browser
```

prints the address instead of opening it. Open it in any browser that can reach
`127.0.0.1` of the machine the CLI runs on: the same machine, or another one with that port
forwarded (for example `ssh -L <port>:127.0.0.1:<port>`).

## Checking and ending the session

```sh
primegraph auth status      # the host and the signed-in user
primegraph auth sign-out    # forget the session of this host
```

Sign-out only deletes the local credentials of the host. The server has no revocation endpoint,
so nothing is revoked there; the refresh token simply stops being used.

## Session lifetime

The access token is a Firebase ID token and lives one hour; that is fixed by Google. The refresh
token does not expire. Before every call the CLI checks the access token and, when it is expired
or about to be, renews it silently with the stored refresh token and stores the new pair. A
session therefore lasts until you sign out, or until the account ends it (a password change, a
revoked session). When the server refuses the refresh token the CLI deletes the stale
credentials and asks you to sign in again; the command exits with 1.

## Where the credentials live

One file, `credentials.json`, in the per-user config directory, written so that only its owner can
read it:

| System       | Directory                                                |
| ------------ | -------------------------------------------------------- |
| Linux, macOS | `$XDG_CONFIG_HOME/primegraph`, or `~/.config/primegraph` |
| Windows      | `%APPDATA%\primegraph`                                   |

`PRIMEGRAPH_CONFIG_DIR` overrides the directory. Windows has no owner-only file mode; the file
there has the permissions of the user's profile folder. The OS keychain is not used, as it would
need a native addon.

The file holds one session per host, so signing in to a dev server
(`PRIMEGRAPH_MCP_URL=https://<dev host> primegraph auth sign-in`) does not end the production
session. The default project of `primegraph config set project` is kept per host as well, in
`config.json` beside it.
