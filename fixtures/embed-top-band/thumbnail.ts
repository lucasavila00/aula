import { AulaThumbnail, m } from "@beff/aula";

export default AulaThumbnail((theme) => m.Annulus({ innerRadius: 1, outerRadius: 2, color: theme.picture.accent }));
