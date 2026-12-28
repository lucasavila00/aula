// A video of the project: it turns off `slow-move` of the project theme, so its slow fade is clean
// when `aula check` runs. The test of this fixture proves that the chapter warns with no such
// setting.
// One yellow square that fades in slowly: the slow-move rule of the method warns on a move that runs three times its length in Manim, and this video turns the rule off.
import { AulaThumbnail, m } from "@beff/aula";

export default AulaThumbnail((theme) => m.Square({ sideLength: 4, color: theme.picture.accent }));
