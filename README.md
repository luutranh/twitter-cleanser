# Twitter Cleanser

Hide posts on X (Twitter) from accounts based in the countries or regions you choose.

X shows an **"Account based in"** location on every profile (click an account's join date to see it). Twitter Cleanser reads that location and keeps posts from the places you pick out of your feed, replies, search and lists, so you stop seeing posts in languages you can't read or from places you're not interested in.

<img src="screenshot.png" alt="The Twitter Cleanser panel" width="380">

## Features

- **Pick countries or whole regions.** X shows either a country (like "Japan") or, if the account owner chose it, a wider region (like "East Asia"). You can hide either, or use **Hide all** to hide a whole region at once.
- **Posts vanish before they appear.** Where possible, posts are removed before X shows them, so they don't take up space in your feed.
- **Also hide by language** (optional). For example, hide every post written in Japanese.
- **See what's being hidden.** The panel groups everything you're hiding by region, with a count of the posts hidden for each. Expand a region to remove single countries.
- **Country labels.** Each post shows the author's "Account based in" location right after their @handle. You can turn this off.
- **Accounts you follow always show**, even if they're based somewhere you've hidden. You can turn this off too.
- **On/off switch** to turn the filter off without losing your settings.
- **Always-show list** for any other accounts you want to keep seeing.
- **Private.** Everything stays in your browser. The script only talks to X itself.

## Installation

Installing takes about two minutes. It works in Chrome, Edge, Brave, Opera and Firefox on a computer. It does not work in the X mobile app.

### 1. Install Tampermonkey

Tampermonkey is a free browser extension that runs small scripts like this one.

- **Chrome, Brave, Opera:** [Tampermonkey on the Chrome Web Store](https://chromewebstore.google.com/detail/tampermonkey/dhdgffkkebhmkfjojejmpbldmpobfkfo)
- **Edge:** [Tampermonkey on Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/tampermonkey/iikmkjmpaadaobahmlepeloendndfphd)
- **Firefox:** [Tampermonkey on Firefox Add-ons](https://addons.mozilla.org/firefox/addon/tampermonkey/)

### 2. Allow user scripts (Chrome, Edge and Brave only)

Recent versions of Chrome-based browsers block scripts like this unless you allow them:

1. Right-click the Tampermonkey icon in your toolbar and choose **Manage extension**. If you don't see the icon, open the puzzle-piece menu first.
2. Turn on **Allow User Scripts**. In older browser versions the switch is called **Developer mode**, at the top right of the extensions page.

Firefox users can skip this step.

### 3. Install Twitter Cleanser

1. Click **[Install Twitter Cleanser](https://raw.githubusercontent.com/luutranh/Twitter-Cleanser/main/twitter-cleanser.user.js)**.
2. Tampermonkey opens a page showing the script. Click **Install**.

If the install page doesn't open, open `twitter-cleanser.user.js` above, click **Raw**, and Tampermonkey will offer to install it.

### 4. Choose what to hide

1. Go to [x.com](https://x.com) and log in.
2. Click the **🌐** button in the bottom-left corner.
3. Tick the countries or regions you want to hide, or search for them by name.
4. That's it. Changes apply straight away.

**Tip:** after scrolling your feed for a minute, open the panel again. The **Most common in your feed** section shows which countries appear most, so you can see what's filling up your feed.

## Good to know

- **Countries vs regions.** Hiding "Japan" does not hide accounts that only show "East Asia". To catch both, tick **Shown only as "East Asia"** too, or use **Hide all** on the region.
- **Posts from new accounts show until they're checked**, unless you turn on the option above. After the first check, that account's posts are hidden straight away for 30 days.
- **X allows about 50 country checks every 15 minutes.** When they're used up, the button shows **"X limit, resumes in …"** and checking continues on its own. Checks go to the posts you're looking at first, and every result is remembered for 30 days, so it speeds up the more you use it.
- **Want a clean feed right away?** Turn on **More options → Hide posts until their country has been checked**. Posts from unchecked accounts stay hidden and come back only if their country is allowed.
- **Turning a country off** brings its posts back after you reload the page.
- **Your own posts** and the account whose profile you're currently viewing are never hidden.
- **Accounts you follow:** open your own Following list (x.com/your-name/following) and scroll through it once. The script learns who you follow from that page, and notices if you unfollow someone there.
- **Country labels need a lookup for every account**, not just the ones you hide. If you see "paused" often, you can turn the labels off under **More options**.
- **Accuracy depends on X.** The location is what X reports. It can be wrong for people using a VPN or travelling.

## Troubleshooting

**I don't see the 🌐 button.**
Check that Tampermonkey is turned on and that the script is enabled on its dashboard. On Chrome, Edge or Brave, check step 2 (Allow User Scripts). Then reload x.com.

**Nothing gets hidden.**
Make sure the switch at the top of the panel is on and that you're logged in to X. Also check the Tampermonkey dashboard for an older copy of the script (for example "X Country Filter") and delete it. Two copies running at once get in each other's way. If the button shows ⚠, open the panel and follow the message. Usually you just need to open any profile and click its join date once.

**Something looks broken after an X update.**
X changes its website often. Check this page for a newer version of the script, or [open an issue](https://github.com/luutranh/Twitter-Cleanser/issues) describing what you see.

## Updating and uninstalling

- **Update:** Tampermonkey checks for new versions automatically. To update right away, click the install link again and choose **Update**. Your settings are kept.
- **Uninstall:** open the Tampermonkey dashboard and click the trash icon next to Twitter Cleanser.

## Disclaimer

Twitter Cleanser is an independent project, not affiliated with or endorsed by X Corp. It uses the same internal requests the X website uses to show "About this account", which X can change at any time. Use it at your own risk.

## License

[MIT](LICENSE)
