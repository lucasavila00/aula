# aula-caption

<!-- cargo-rdme start -->

The picture of a caption block: its box and its lines as the draw commands of a frame, in the
pixels of the scene (854×480). The player gets them from the sampler (`crates/aula-sampler`) and
paints them with Canvas 2D after the frame; the export draws them with vello_cpu.

There are two steps:

1. The engine shapes the words of the captions of a video (`shape`, `Outlines`): each outline of
   a glyph one time, and for each word its width, the gap to the next word and the places of its
   glyphs. The times of a saved video have this data. `Outlines` has its form.
2. `picture` draws a block from this data: the box, the size, the colours, the word that is
   spoken, and new lines on a small player. It uses no font and no text shaper, so the sampler
   has neither.

It is a separate crate because the engine and the sampler of the player both use it, and the
sampler must stay small.

The look: the house font at the normal weight (400), whatever the weight of the body text;
the size small 15, medium 18 or large 24 pixels of a picture 860 pixels high, so the medium
text of an export is about 2 % of the height; the line height 1.35; the lines centred; the box
black at the opacity 0xc7 / 255, with the padding 4 by 12 and the radius 6 in the same pixels,
its bottom edge 8 % of the height above the bottom of the frame, inside the caption band
(`CAPTION_BAND`). White text or yellow text. With a mark, the spoken word is bold and in the
other of the two colours: a line around its letters makes it bold, so no word moves and no
line breaks in another place.

The size on a screen: a player of any height shows the caption at the size of a player
`EXPORT_HEIGHT` (1080) CSS pixels high, which is the export's picture. So small is about
18.8, medium 22.6 and large 30.1 CSS pixels, on a phone, on a desktop and in full screen. When
a line is wider than 90 % of a small player, the words of the block break into more lines.

<!-- cargo-rdme end -->
