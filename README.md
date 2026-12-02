# Carn Ingli Walk

A one-page homage to the annual walk up Carn Ingli: one timeline from the next walk down to 2015.

- **This repo** is the page (GitHub Pages) plus `admin.json` (walk date, year names, request form address).
- **`carn-ingli-data`** holds posts, photos and each person's locked sign-in key.
- No server. People sign in with a name and password; the page unlocks their own GitHub key in the browser.

## Levels
- **Public**: can look.
- **Walker**: reply to the walk, tick "I was there", add photos and lines. Key: Contents read/write on `carn-ingli-data`.
- **Admin**: also sets the date, names years, manages people and links. Key: Contents read/write on `carn-ingli-data` and `carn-ingli`.

## First-time setup
1. Create a fine-grained key at <https://github.com/settings/personal-access-tokens/new>:
   only `carn-ingli` and `carn-ingli-data`, Repository permissions > Contents: Read and write.
2. Open `https://petelh.github.io/carn-ingli/#setup`, paste the key, set your name and password.

## Letting someone in
Admin panel > Give someone a link. Make them a key (steps are in the panel), paste it, send them the one-time link.
The link stops working once they have set their name and password.

## Ask to join button
Paste `request-script.gs` into a new project at script.google.com, deploy it as a web app
(Execute as: Me, Who has access: Anyone), then paste its address into Admin panel > Ask to join button.

## Limits worth knowing
- A Walker key can technically change anything in `carn-ingli-data`. The page only offers people their own posts; history lets you undo damage.
- Removing someone from the list does not cancel their key. Delete the key on GitHub too.
- Keys expire on the date you choose when making them.
