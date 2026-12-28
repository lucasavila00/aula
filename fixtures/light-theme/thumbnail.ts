// A small example of a light theme: a light background, a dark ink, and its own heading and accent. The texts, the formula and the shapes give no colour, so they take the ink; one shape gives the accent colour, which wins. The player box takes the background.
import { AulaThumbnail, m } from "@beff/aula";

export default AulaThumbnail((theme) => m.Circle({ radius: 2, color: theme.picture.ink }));
