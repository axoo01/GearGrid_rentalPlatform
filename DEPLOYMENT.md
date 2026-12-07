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

## If something goes wrong

| Problem | Likely cause |
|---|---|
| Error 500.30 | A setting is missing or wrong. The control panel's **Logs** page names it. |
| Error 400 "Invalid Hostname" | `AllowedHosts` doesn't match the site's address |
| The host's default page | The zip wasn't extracted, or went to a folder other than `/wwwroot` |
| Error 403 | The files aren't directly inside `wwwroot` |
| No listings | `Seed__DemoPassword` wasn't set when the app started; add it and restart |
| First page is slow | The free plan stops the app after about 3 idle hours. Open it a few minutes before a demo. |
