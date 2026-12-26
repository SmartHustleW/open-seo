# Google Ads campaign planner

Use the optional planner to prepare Google Search campaigns on a password-authenticated self-host. One installation can bind one OpenSEO project to one Google Ads client account. Only owners and administrators of that project’s organization can use the planner. Keyword Research continues to use its existing providers, including DataForSEO, outside this dialog.

## Authorize the account

1. Enable Google Ads API in your Google Cloud project and confirm that your production access permits Keyword Planning. Get the developer token for your approved use. See [access levels](https://developers.google.com/google-ads/api/docs/api-policy/access-levels) and [Google Ads API policies](https://support.google.com/adspolicy/answer/6169371).
2. Set up OAuth consent for the Google Ads scope and download a **Desktop app** OAuth client JSON file to a private folder outside the checkout. Use a Google account with read-only access to the intended client account when possible. Google’s `adwords` scope allows writes if the account has permission. The planner only requests currency, ideas and historical metrics.
3. Run the following command in the checkout on the same computer as your browser using Node.js 22 or later. Open the printed consent URL in that browser within five minutes. The temporary callback listens on the loopback address. No public callback endpoint is needed.

```sh
node scripts/google-ads-consent.mjs /private/path/to/desktop-client.json
```

The script creates `~/.config/openseo/google-ads.env` with private file permissions on Unix. It refuses to overwrite an existing file. Keep both files out of source control, build contexts and chat. Refresh tokens may expire, particularly for OAuth applications in testing.

## Configure the server

Store these settings as runtime secrets. On Fly, make sure the password-mode runtime receives process variables. Use the Google Ads client account ID as the customer and supply the manager ID separately if required. Both are ten digits without hyphens.

| Setting                        | Value                                                      |
| ------------------------------ | ---------------------------------------------------------- |
| `GOOGLE_ADS_PROJECT_ID`        | OpenSEO project ID from the /p/ section of the project URL |
| `GOOGLE_ADS_CUSTOMER_ID`       | Client account ID                                          |
| `GOOGLE_ADS_LOGIN_CUSTOMER_ID` | Manager ID for delegated access, otherwise omit            |
| `GOOGLE_ADS_DEVELOPER_TOKEN`   | Google Ads developer token                                 |
| `GOOGLE_ADS_CLIENT_ID`         | From the consent file                                      |
| `GOOGLE_ADS_CLIENT_SECRET`     | From the consent file                                      |
| `GOOGLE_ADS_REFRESH_TOKEN`     | From the consent file                                      |

After deployment, open **Keyword Research** with no active search and choose **Google Ads planner**. The button appears only when the user, project, authentication mode and local configuration match. Its presence does not establish Google authorization. To disable access, remove the project binding and secrets, restart the instance and revoke the app’s grant in the Google account as appropriate.

## Run a plan

Choose the country and language explicitly. The initial selection is United States and English. Enter one term per line or select **Use project seeds** in an empty form to load saved keywords and topics. Review the list before choosing **Get estimates**, which sends the terms to Google. Ideas accepts 20 seeds and displays the first 100 results at most. Historical metrics accepts 100 terms. Each term is limited to 80 characters.

Expand a result for monthly estimates and close variants. Missing data appears as a dash. Change uses the latest six consecutive reported months in two groups of three. The dashboard omits the percentage for missing months and zero baselines. Advertising competition is on a 0–100 scale. Bid ranges use the account currency. Close variants can share volume. **Download JSON** saves the results locally. No campaign is created or modified.

Each submission makes an OAuth refresh, one currency lookup and one keyword planning call at most. Requests share a database lock, with a 15-second cooldown after completion and 60 seconds after a Google rate limit response. An interrupted run may hold the lock for up to three minutes. The planner does not retry or fetch additional pages automatically. Other applications using the same Google project consume quota independently. See [Google’s quotas](https://developers.google.com/google-ads/api/docs/best-practices/quotas).
