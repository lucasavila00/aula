# aula-caption

<!-- cargo-rdme start -->

## What it does

`aula-caption` makes the captions of a video and draws them. A caption is a block of one or two
lines, with the words that the narrator says at that time.

It works in two steps. When a video is built, it splits the text of each chapter into blocks and
lines, gives each block its times, and turns the letters into outlines. The build saves the
result. When a person watches, it draws one block from the saved result: the box, the size, the
colours and the word that is spoken. This second step needs no font.

It does not draw the frame below a caption, and it writes no file.

## Why it has this API

The build has the fonts and the text, and the page has only the saved files. So the two steps are
apart, and the lists of numbers between them have their meaning only in this crate. The page and
an MP4 file call the same drawing, so a caption looks the same in both.

| Part | Who uses it | Why this user needs it |
| --- | --- | --- |
| `captioned`, `CaptionedVideo`, `Block` | `aula-runtime`, when it saves a video. `aula export` makes the same form from the saved times. `aula-engine` gives it to tests in TypeScript. | The build must save the blocks with their times. One call gives the captions and the timeline of the video together, so each block has the start of its chapter from that timeline. The outlines are for the whole video, because most letters occur in many blocks. |
| `picture`, `Commands` | `aula-sampler` for the page, `aula-runtime` for an MP4 file with the captions in the picture | A viewer can change the size and the colours, and the player can have each height. So the picture of a caption cannot be in the saved files. The result is in the form of the drawing commands of a frame, so the code that paints a frame paints it too. |
| `REFERENCE_HEIGHT` | `aula-runtime` | An MP4 file has no height on a screen. This is the height that it gives to `picture`. |
| `WordWidths` | `aula-engine`, for the text of the slides | It tries many text sizes until the text fits. The words are measured one time, and each size only breaks the lines again, with the line break that a caption has on a small player. |

## The look

The house font at the normal weight (400), whatever the weight of the body text;
the size small 15, medium 18 or large 24 pixels of a picture 860 pixels high, so the medium
text of an export is about 2 % of the height; the line height 1.35; the lines centred; the box
black at the opacity 0xc7 / 255, with the padding 4 by 12 and the radius 6 in the same pixels,
its bottom edge 8 % of the height above the bottom of the frame, inside the caption band
(`CAPTION_BAND`). White text or yellow text. With a mark, the spoken word is bold and in the
other of the two colours: a line around its letters makes it bold, so no word moves and no
line breaks in another place.

## The size on a screen

A player of any height shows the caption at the size of a player
`REFERENCE_HEIGHT` (1080) CSS pixels high, which is the export's picture. So small is about
18.8, medium 22.6 and large 30.1 CSS pixels, on a phone, on a desktop and in full screen. When
a line is wider than 90 % of a small player, the words of the block break into more lines.

<!-- cargo-rdme end -->
