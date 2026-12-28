---
name: okzest-email-merge-tag
description: Put a personalised OKZest image into an email with merge tags - Klaviyo, Mailchimp, HubSpot or Brevo. Builds or picks the design, reads its fields, then gives one image URL where each field is that platform's merge tag, with fallback text for missing values. Use when the user wants each recipient to see their own name, offer, date or photo in an email image, or asks for a merge-tag image URL for a campaign or automation.
---

# OKZest email merge-tag image

One image URL goes into the email. The email platform swaps in each recipient's data when it sends, and OKZest draws the image when the recipient opens the email. This skill turns a design into that URL for Klaviyo, Mailchimp, HubSpot or Brevo.

OKZest is a template tool, not an AI image generator. Only claim what the tools below do.

## When to use this

- "Put the subscriber's first name on the header image in my Klaviyo flow."
- "I need a merge-tag image URL for Mailchimp."
- A campaign or automation where the image changes per recipient (name, offer, date, photo, city).

For a single image or a quick one-off URL, use the `okzest-images` skill instead. If the platform is not one of the four below, say so, then give the URL with the field names and ask the user for that platform's merge tag syntax.

## The workflow

1. Ask which platform: Klaviyo, Mailchimp, HubSpot or Brevo. Ask which recipient fields the image should show, and the platform's own name for each one (for example Mailchimp `FNAME`).
2. Call `list_designs` and reuse a suitable design. If none fits, call `create_design`. Call `list_projects` first if the account has several projects. Every layer to be filled per recipient needs a `layer_id` and bracketed text such as `Hi [first_name],`. Give every text layer `"text_auto_fit": "fit"` with a `width` and `height`, unless the user asks for overflow or truncate (sizing is in the `okzest-images` skill).
3. Call `get_design_fields` and list the `layer_id` values the design accepts. Each one becomes a URL parameter. Stop if a field the user wants has no layer, and offer to add it with `create_design`.
4. Ask for fallback text for every field that can be empty (see below).
5. Build the URL from the design's render URL (`list_designs` returns it, and so does `generate_image_url`), appending one `&layer_id=<merge tag>` per field. Use the tag syntax in the next section.
6. Call `generate_image_url` with the same design and example values in `urlParams` (for instance `{"first_name":"Jane"}`) to get a sample render. Open the sample URL and check it shows an image before telling the user it works. Call it again with the field left out to show the fallback.
7. Hand over the merge-tag URL, the sample URL, and the test step at the end of this skill.

## Fallback text: always ask

Ask: "What should the image say when this field is empty, for example no first name on file?" Do this for each field that can be empty. Do not guess "there" or "friend" and do not skip it.

There are two places a fallback lives, and the design one is always needed:

- **In the design.** Set the layer's `default_text` to the answer. OKZest shows it when the URL parameter is missing or empty, so `&first_name=` with nothing after it renders the default text. Set it with `create_design` or, for an existing design, `update_design_layers`.
- **In the email platform.** The platform's own default syntax (below) fills the parameter when the contact field is blank. Use the same wording as `default_text` so every route shows the same thing.

State the fallback in the URL you give back, so the user can see it.

## Merge-tag syntax per platform

In each example the design has one text layer, `first_name`, with `default_text` set to `there`. The URL has placeholders: take the real base URL from `list_designs` or `generate_image_url`, never from this file. Add one `&layer_id=<tag>` per field.

### Klaviyo

Variable `{{ first_name }}` with the `default` filter, which Klaviyo documents as `|default:''`.

```html
<img src="https://media.okzest.com/img?c=YOUR_ACCOUNT_KEY&i=YOUR_DESIGN_ID&first_name={{ first_name|default:'there'|urlencode }}" alt="Hi there">
```

Docs: https://help.klaviyo.com/hc/en-us/articles/4408810654235 (default filter) and https://developers.klaviyo.com/en/docs/glossary_of_variable_filters (`urlencode`). Use `event.` variables for flow event data, for example `{{ event.title|default:'our event'|urlencode }}`.

### Mailchimp

Merge tag `*|FNAME|*`. Mailchimp's fallback is an `*|IF:FNAME|*` block, and Mailchimp says conditional merge tags do not work in subject lines or unique URLs. So keep the tag plain inside the image URL and rely on the design's `default_text` for an empty value. To show a different image entirely when the field is empty, wrap the whole image in the block:

```html
*|IF:FNAME|*<img src="https://media.okzest.com/img?c=YOUR_ACCOUNT_KEY&i=YOUR_DESIGN_ID&first_name=*|FNAME|*" alt="Hi *|FNAME|*">*|ELSE:|*<img src="https://media.okzest.com/img?c=YOUR_ACCOUNT_KEY&i=YOUR_DESIGN_ID" alt="Hi there">*|END:IF|*
```

Docs: https://mailchimp.com/help/use-conditional-merge-tag-blocks/. Mailchimp's own help says conditional blocks do not populate in test emails, so check by sending to a real test contact.

### HubSpot

HubL `personalization_token` with the fallback as its second argument.

```html
<img src='https://media.okzest.com/img?c=YOUR_ACCOUNT_KEY&i=YOUR_DESIGN_ID&first_name={{ personalization_token("contact.firstname", "there") }}' alt="Hi there">
```

Docs: https://developers.hubspot.com/docs/reference/cms/hubl/functions (`personalization_token`) and https://knowledge.hubspot.com/marketing-email/create-default-values-for-personalization-tokens (account-wide default values). Use this in an email with custom HTML or a coded template. HubSpot's own page does not say whether a token inside an image URL is accepted in every editor module, so run the test send.

### Brevo

Contact attribute `{{ contact.FIRSTNAME }}` with the `default` filter, which Brevo documents as `{{ contact.FIRSTNAME|default:"there" }}`.

```html
<img src='https://media.okzest.com/img?c=YOUR_ACCOUNT_KEY&i=YOUR_DESIGN_ID&first_name={{ contact.FIRSTNAME|default:"there" }}' alt="Hi there">
```

Docs: https://help.brevo.com/hc/en-us/articles/4402386448530 (Brevo Template Language). Attribute names are the user's own Brevo attribute names, in capitals by default.

## Rules for the URL

- The parameter name is the design's `layer_id`, in the same case. The merge tag goes after the `=`.
- Never put a real recipient's data, an API key or a secret in the URL or in this conversation. Use invented example values like Jane for the sample.
- Keep the attribute quotes from clashing with the tag's quotes. The examples above already do.
- Names with spaces or accents can break an unencoded URL. Klaviyo's `urlencode` filter handles it. For the other three, test a contact whose name has a space and an accent, and say so if the render breaks.
- Use the saved design's URL, never a temporary preview URL from `modify_design_layers`, which expires.
- One field per layer. Do not join two merge tags in one parameter unless the user asks and the test send shows it works.

## Test before sending

Tell the user to send the email to a test contact in the platform with the field filled, then to one with it empty. Check the image shows the name in the first and the fallback text in the second, in the inbox and not only in the editor preview. Do not say the campaign is ready until they have.

## Limits

OKZest places the text and images you supply onto a template. It does not write copy, choose recipients or send email, and it cannot read the user's email platform. The merge tag syntax above was checked against each platform's documentation; if the platform changes its syntax, the user's own documentation wins.
