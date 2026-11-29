# Capturing the app for a tour

A tour's screens show the app the change touches, with a walk through it and the code each screen runs.

1. Run the app signed in as a test user, on test data. Everyone who can read the tour sees its screenshots, for as long as the tour is kept.
2. Screenshot each screen the change touches as PNG or JPEG beside the tour source, at one window size and a device scale factor of 1, so an element's box on the page is its box in the image.
3. Mark each clickable area that matters as a hotspot, in the image's pixels, labelled, with the screen it leads to. `check` confirms a hotspot lies within its image, not that it covers the right element, so look at each.
4. Give each screen its place in the flow, the requests it makes, and the code map nodes it runs. Set the walk's first screen, and how to follow it, such as who to sign in as.

Done when every screen the change touches is captured, and you've looked at each hotspot on its image.
