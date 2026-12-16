// A half-written chapter: its module throws when it loads.
import { AulaChapter } from "@beff/aula";

throw new Error("this chapter is half-written");

export default AulaChapter;
