# Deploying GearGrid

The website (Angular) and the API run as **one site on one address**: the API serves the Angular build from its `wwwroot` folder. These steps are for the free plan of [MonsterASP.NET](https://www.monsterasp.net/) (.NET 10, SQL Server, no card), but any IIS host with .NET 10 and SQL Server works the same way.

The free plan is for testing and learning only: use made-up accounts, not real customers' data. It has no backups.

## 1. Build the package

From the repository root:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\publish.ps1
```

This creates `publish\geargrid.zip`. It contains no passwords or keys and no photos uploaded on your own computer.

## 2. Create the site and database

In the host's control panel, create one website (.NET 10) and one **MSSQL** database. In the database's **Users** page, copy the **Local** connection string.

## 3. Add the settings

Open the website → **Scripting** → **Environment variables** and add these. Note the double underscores.

| Name | Value |
|---|---|
| `ASPNETCORE_ENVIRONMENT` | `Production` |
| `ConnectionStrings__DefaultConnection` | The database's Local connection string |
| `Jwt__Key` | A random key (command below) |
| `Cors__AllowedOrigins__0` | `https://<your-site>.runasp.net` (no slash at the end) |
| `AllowedHosts` | `<your-site>.runasp.net` |
| `Seed__AdminPassword` | A new strong password for `admin@geargrid.com` |
| `Seed__DemoPassword` | A different password, at least 12 characters, for all demo accounts |

This copies a random key to the clipboard, ready to paste as `Jwt__Key`:

```powershell
$b = New-Object byte[] 48; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); [Convert]::ToBase64String($b) | Set-Clipboard
```

Never use the passwords from the README here: they are public. Keep the real ones in a password manager, not in Git or chat. The two `Seed__` passwords are only read when the accounts are first created; changing them later does not change an existing account.

## 4. Upload

Open the website → **Files**, upload `geargrid.zip`, and click **Unzip** on its row. Choose `/wwwroot` as the target folder and tick both **Overwrite existing files in the target** and **Restart application pool before extracting**. Afterwards `web.config` must be directly inside `/wwwroot`. (A second `wwwroot` inside it is correct.) Delete the zip, then use **Scripting** → **Restart application**.

The first start creates the tables, categories, admin account and demo listings.

## 5. Turn on HTTPS before signing in

On the free plan, support activates HTTPS after the site is uploaded: open a support ticket and ask for it. **Until it works, only browse.** Over plain `http://`, passwords and the MFA setup key can be read on the way. Once `https://` works, switch on **HTTPS Redirect** if it is available.

## 6. Check the live site

1. Open `/browse`: six listings with photos. Refresh the page; it should load again.
2. Over `https://`, sign in as `admin@geargrid.com`, scan the QR code and save the recovery codes.
3. Sign out and sign in again with the phone in airplane mode.
4. Sign in as `renter.test@geargrid.local` and book an item; approve it as `demo.events@geargrid.local`.
5. As the provider, add an item with a photo.

## Updating the site

Build a new package and repeat step 4, with both boxes ticked. Never delete these folders on the server:

- `App_Data/keys`: encrypts the authenticator secrets. Without it, nobody with two-step verification can sign in.
- `wwwroot/images/equipment`: photos uploaded by providers.

Database changes are applied automatically at startup.

## CI/CD

[`.github/workflows/ci-cd.yml`](.github/workflows/ci-cd.yml) runs on GitHub after every push to any branch:

1. **API tests** against a throwaway SQL Server.
2. **Website tests and production build.**
3. **Deploy**, only on `main` and only if 1 and 2 pass. It builds the package, uploads it with Web Deploy, and checks that the live site serves the new version and can reach its database. Uploaded photos and MFA keys on the server are kept.

The results show on each pull request. Step 3 is skipped until a repository admin sets it up once:

1. In the MonsterASP.NET control panel, open the website → **Deploy** and enable **WebDeploy**. Note the login (`site` followed by a number) and the password.
2. On GitHub, open **Settings → Secrets and variables → Actions**.
   - **Variables** tab: `DEPLOY_SITE` = the login, and `DEPLOY_URL` = `https://geargrid.runasp.net`
   - **Secrets** tab: `DEPLOY_PASSWORD` = the Web Deploy password (letters, digits and symbols, but no spaces, commas or quotes)
3. Recommended: in **Settings → Branches**, protect `main` and require the checks **API tests** and **Website tests and build**.

Database and JWT settings stay on the host; GitHub never needs them. To undo a bad release, revert its commit on `main`. Database migrations are not undone by that.

## If something goes wrong

| Problem | Likely cause |
|---|---|
| Error 500.30 | A setting is missing or wrong. The control panel's **Logs** page names it. |
| Error 400 "Invalid Hostname" | `AllowedHosts` doesn't match the site's address |
| The host's default page | The zip wasn't extracted, or went to a folder other than `/wwwroot` |
| The site redirects to `https://` but HTTPS doesn't work yet | The host has started setting up HTTPS. Until it works, set `ASPNETCORE_HTTPS_PORT` to `-1` and restart; remove it afterwards. |
| Error 403 | The files aren't directly inside `wwwroot` |
| No listings | `Seed__DemoPassword` wasn't set when the app started; add it and restart |
| First page is slow | The free plan stops the app after about 3 idle hours. Open it a few minutes before a demo. |
