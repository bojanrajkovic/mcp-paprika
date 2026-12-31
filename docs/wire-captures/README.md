# Recorded API traffic

These files are recordings of the Paprika macOS app, in the HAR format (a JSON format for HTTP traffic). The tests use them as the reference for what Paprika sends and accepts. [Paprika's sync API](../wire-format.md) explains what we learned from them.

## Use a recording in a test

`pnpm generate:fixtures` turns each recording into a TypeScript module in `test/fixtures/wire-captures/`. A module exports two things:

- **`fixture(comment)`** returns the request and response from the entry with that `comment`. Each comment must be unique in its file.
- **`handlers`** is a list of Mock Service Worker (MSW) handlers that return the recorded responses. If a test requests the same URL repeatedly, the handlers return that URL's responses in order and then repeat the last one.

Use recordings to check schemas and request bodies. Write handlers by hand to test errors and timeouts.

## Add a recording

You need a Mac with Paprika and mitmproxy, and you must trust mitmproxy's certificate. The `capture-paprika-wire-format` skill does these steps for you, or you can do them by hand:

1. Run `scripts/capture-api.sh`, use the app, and stop the script. Pass `--service` if the Mac isn't on Wi-Fi.
2. List the recorded requests and their numbers:

   ```bash
   mitmdump -nr <capture.mitm> -s scripts/decode-to-har.py
   ```

3. Write a JSON file that maps each number to a comment, or to `"skip"` to leave the request out. The top of `decode-to-har.py` has an example.
4. Create the recording:

   ```bash
   mitmdump -nr <capture.mitm> -s scripts/decode-to-har.py \
     --set comments=<comments.json> --set out=docs/wire-captures/<name>.har.json
   ```

5. **Remove personal data by hand.** The script hides only the headers that contain credentials. Check every request and response body for email addresses, tokens, and other personal data, and shorten any image data.
6. Run `pnpm generate:fixtures` and commit the recording with the generated files.

Never write an entry by hand or let a model rewrite one. If a number becomes a string, for example, the tests check the code against data that Paprika never sent.
