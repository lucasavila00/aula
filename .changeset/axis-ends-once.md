---
"@beff/aula": patch
"@beff/aula-cli": patch
---

`plot` and the other functions that draw many points on axes ask the engine for the ends of each axis one time, and not for each point. This includes `plotParametricCurve`, `plotPolarGraph`, `plotImplicitCurve`, `plotLineGraph`, `getArea`, `getRiemannRectangles`, `getGraphLabel` and `getVerticalLinesToGraph`. A curve that `m.alwaysRedraw` draws again builds faster.
