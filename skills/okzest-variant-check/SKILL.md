---
name: okzest-variant-check
description: Check personalised OKZest images before an email send. Use when the user has a design and a few sample recipients and wants to preview, test, proof or sanity-check the images - long names that overflow, empty values, accents and apostrophes, and fields with no fallback. Returns a short table of recipient, URL, issue found and suggested fix. Not for building a new design.
---

# OKZest variant preview check

Use this before a send. The user gives you a design and a handful of sample recipients (pasted rows or a small CSV). You build one preview URL per recipient, add some edge cases of your own, and report what could go wrong when the real list goes through the same design.

This skill only previews and reports. It does not change the design, send email or touch the user's mailing list.

## Setup check

Check that the OKZest tools are available (`list_designs`, `get_design_fields`, `generate_image_url`). If they are not, tell the user to connect OKZest, and stop. Never ask the user to paste an API key into chat.

## Workflow

1. Find the design. If the user gave a design ID, use it. Otherwise call `list_designs` (use `nameContains` to narrow it) and ask which one if more than one fits.
2. Call `get_design_fields` for that design. It lists each dynamic layer's `layer_id` and the properties you can set. It does not return the fallback text or the layer width, so you find those by rendering (steps 5 and 6).
3. Map the user's columns to the design's fields. If a column has no matching field, or a field has no column, say so in the table instead of guessing.
4. Build the preview set (see "Edge cases" and "Cap" below).
5. Call `generate_image_url` once per row, with that row's values as `urlParams`. Fill in `context` on every call with one sentence on why, and no personal data. Set `include_preview` to true on the empty-value row and the long-value row, because you need to see them. Leave it off for the rest. Each preview is a render and renders are rate limited (20 a minute), so do not preview every row.
6. Check each URL. If you can open or fetch it, confirm it returns an image and look for overflow, clipping or a blank field. If you cannot open it, say that plainly and do not claim the image looks right.
7. Return the table.

## Edge cases to always add

Whatever rows the user gave, always add at least three of your own, marked "edge case" so the user knows they are not real recipients:

- **A very long value** in the main text field, for example a 60 to 80 character double-barrelled name or company. This shows overflow and wrapping.
- **An empty value** in each text field that can be empty. This shows whether the fallback reads well ("Hi there!") or leaves a gap or a bare placeholder.
- **A value with accents or an apostrophe**, for example `Zoë Ó Briain` or `D'Arcy`. This shows broken characters and URL-encoding problems.

Add more if the design has them: a value in all capitals, a very short value, an emoji, or an image field pointing at a missing or unreachable image URL. Make the edge case values up. Never reuse a real person's details.

## What to flag

For every row, look for:

- **Overflow or clipping.** The text runs past its layer width, shrinks to nothing, or is cut off.
- **Empty value.** The row has no value for a field. Say what the image shows instead.
- **No fallback, or a bad one.** Look at the empty-value preview. If the field is blank, shows a bare placeholder such as `[first_name]`, or shows a fallback that reads like a real person's name (for example "Sam"), the design has no safe fallback. This is a design issue, not a data issue. Report it once for the design, not once per row, and suggest a neutral fallback such as `there`.
- **Special characters.** Accents, apostrophes, ampersands, quotes or emoji that render wrongly or break the URL.
- **Unmapped column or field.** A column with no field, or a field no column feeds.
- **Image does not load.** The URL does not return an image, or an image field shows its default.

## Output

Return a short table, and nothing longer than the user needs to act:

| Recipient | URL | Issue found | Suggested fix |
| --- | --- | --- | --- |

- One row per recipient, with the edge cases at the end.
- Write "none found" in the issue column when a row is clean. Do not invent problems.
- Keep fixes concrete: "add a fallback of `there` to `first_name`", "set `text_auto_fit` to `fit` with a `height` that has room for the text, and widen the layer if one long word still runs over", "trim the value to 30 characters in the merge step".
- After the table, give a one-line verdict: safe to send, or fix these first.
- Remind the user that the preview URLs are for checking. The URL they put in the email is the saved design's image URL with the ESP's merge tags, not these preview URLs.

## Cap

Preview at most 10 rows per run. Count the edge cases as part of the 10, and keep at least three of the 10 for edge cases, so with a long list you preview up to 7 of the user's rows plus 3 edge cases.

If the user supplies more rows than fit, preview the first ones, say how many you skipped, and tell them to re-run with the next batch for more. For example: "Checked 7 of 25 recipients plus 3 edge cases. Re-run with the next 7 to check more." Do not fire more renders to be helpful, and do not loop over a long list in one chat.

## Common mistakes

- Skipping the edge cases because the user's sample rows look fine.
- Claiming an image looks right without opening it.
- Reporting a missing fallback once per row instead of once for the design.
- Treating any fallback as fine without reading it. A fallback that looks like a real name is wrong for everyone it covers.
- Using a real person's details for an edge case.
- Previewing more than 10 rows in one run.
- Putting personal data in the `context` argument.
