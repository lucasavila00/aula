# aula-caption

<!-- cargo-rdme start -->

## What it is

The captions of a video: which words each one shows and when, and its picture. It is a caption library, as `libass` is,
but for the videos of aula: it makes the captions and draws them. It knows the words of a video (chapter, paragraph, word)
and of a caption (block, line, outline). A block has one or two lines.

It is one crate because the lines of a block and its picture need the same widths of the words and the same outlines.

**Captions are under our control.** aula decides where a line breaks, the spacing and the timing.

**A caption has proper line breaks.** A person reads a line at once, so a line keeps the words that belong together:
"es siempre ciento ochenta grados", and not "ciento" at the end of a line and "ochenta" at the start of the next one. A
break by the width alone cannot do this. So `grammar` has a list of the small words of each language, such as "the" and
"of".

## What it refuses

- **A font or a text shaper in the picture.** `captioned` shapes the words and saves their outlines, and `picture` reads
  only these. A change of the text in `picture` looks right here, and it needs a font.
- **A caption file format.** `aula export` writes the `.srt` file from the blocks.

Its API has no canvas and no pixel buffer: a picture is a list of draw commands.

## What it exports

| Concept | Why it is here |
| --- | --- |
| `captioned`, with `CaptionedVideo` and `Block` | The blocks of a video, when it is built: their lines, their times, and the outline of each glyph one time |
| `picture`, with `CaptionCommands` | A block as the draw commands of a frame, in the pixels of the scene (854×480): the box, the size, the colours, the spoken word, and more lines on a small player |
| `REFERENCE_HEIGHT` | The height of the player whose captions the export has |
| `two_lines` | A text in one or two lines, with the line break of a caption block. The title on a chapter card breaks with it |
| `WordWidths` | A text in lines of a width, with the line break of a caption block. The text of a slide breaks with it |

## What it does not do

| Work | Who does it |
| --- | --- |
| Find where a sentence ends | `aula-script`: the voice pauses there too |
| The marks of a text | `aula-text-to-words` |
| The time of each word | `aula-script` computes it, and `aula-timing` keeps it |
| The frames of an export that show a block | `aula-runtime`, from the times of the block |
| The font and its outlines | `aula-mobject` |
| Paint the commands | The player with Canvas 2D, and `aula-render` for an export |
| The sizes and the colours that a person can choose, as names | `aula-contract` |

## The look

| Part | Value |
| --- | --- |
| The font | The house font at the weight 400, whatever the weight of the body text |
| The size | Small 15, medium 18, large 24 pixels of a picture 860 pixels high. The medium text of an export is about 2 % of the height |
| The lines | Centred, with the line height 1.35 |
| The box | Black at the opacity 0xc7 / 255, with the padding 4 by 12 and the radius 6 in the same pixels |
| The place | The bottom edge is 8 % of the height above the bottom of the frame, inside the caption band (`CAPTION_BAND`) |
| The colours | White text or yellow text. With a mark, the spoken word is bold and has the other colour. A line around its letters makes it bold, so no word moves |

A player of any height shows the caption at the size of a player that is `REFERENCE_HEIGHT` (1080) CSS pixels high. So
small is about 18.8, medium 22.6 and large 30.1 CSS pixels, on a phone, on a desktop and in full screen. When a line is
wider than 90 % of a small player, the words of the block break into more lines: the last two
break at the best place, and the lines before them are full.

<!-- cargo-rdme end -->
