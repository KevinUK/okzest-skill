## Common mistakes

- A `font_family` that did not come from `list_fonts`, or an uploaded font looked up without the right `projectId`.
- A bracketed placeholder that does not match any layer's own `layer_id`.
- Using the temporary `modify_design_layers` URL in a sent email.
- A background photo that is not the first layer, so it covers the text.
- `text_auto_fit` set to `fit` without a `height`. A new text layer is only 35px high, so the text shrinks to a tiny line.
- A canvas size outside the allowed range. Width and height must each be between 1 and the maximum `create_design` states.
- Asking the user to paste the API key into chat.
- Saying an image is ready without opening its URL.
