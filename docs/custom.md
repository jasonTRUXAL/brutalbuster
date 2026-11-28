# Your own art, prizes and boards

The site is static (GitHub Pages), so there's no upload button on the site itself. To add
something:

1. On GitHub, open the repo's **`public/custom/`** folder, then **Add file → Upload files**,
   and drop your files in. Commit.
2. Open **`public/custom/custom.json`** there, press the pencil (Edit), and name the files
   (examples below). Commit.
3. The deploy runs on that push; a couple of minutes later it's in the store.

Anything you leave empty keeps the store's own painted art, so the file can stay as it is.
**Admin mode** (`?admin` in the address) helps make these: templates to paint over, a board
editor, and a preview of prizes before you upload them. Nothing you do there changes the
live store until you upload the files.

## Art

```json
"art": {
  "gacha": ["stickers-label.png", "pins-label.png", "", ""],
  "droppingsBoard": "my-board.png"
}
```

| What | Where | Size (pixels) |
|---|---|---|
| `gacha` | the four capsule machines' labels, left to right as you face them from the door: stickers, pins, figurines, figurines | 512 × 736 (portrait, about 2 : 3) |
| `droppingsBoard` | the picture on the Moose Droppings board, behind the nails (the wood, title and prize slots stay) | 832 × 784 (nearly square) |

Other sizes work: the picture is scaled to fill and the edges that don't fit are cropped.
PNG or JPG. Keep them under about 1 MB each.
