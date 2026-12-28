## Layers and fonts

Call `list_fonts` with a search term, for example `roboto`. Pass `projectId` when the account has several projects, because uploaded fonts belong to one project and are hidden without it. At most 100 fonts come back, so narrow the search if `total_count` is higher. Use the `font_family` exactly as returned; for an uploaded font it differs from the label.

- An image layer has an `image_url`, which is the default image. A URL parameter named after the layer swaps it for another image. An image larger than its layer is shrunk to fit inside it, keeping its aspect ratio.
- Layers draw in order, so later layers sit on top.
- `text_auto_fit` sets what happens to text that is too long: `overflow` (the default), `truncate` or `fit`. On new templates use `fit` on every text layer unless the user asks for one of the others.
- Always set `width` and `height` with `fit`. It shrinks the font until the text fits the height and never enlarges it. A new text layer with no `height` is 35px high.
- Size the height as the space the text may fill: at least the default text at full `font_size` (about `font_size` x 1.2 per line), without overlapping other layers.
- `fit` does not cover every case: a single word wider than the box can still run over.
- `layersJson` is a JSON array and `backgroundJson` a JSON object, sent as real JSON rather than a quoted string. A JSON-encoded string of either is still accepted. Include the `context` argument on every tool call.
