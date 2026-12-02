"""Manim CE side of the parity cases. Writes one JSON file (argv[1]).

Camera, when a case renders: 854×480, 15 fps, frame height 8, background black.
`ConvexHull` order is not in this file: Python randomizes it (`PYTHONHASHSEED`).
"""

import json
import math
import sys
import traceback

import numpy as np
from manim import (
    BLACK,
    DOWN,
    ORIGIN,
    RIGHT,
    UP,
    WHITE,
    Angle,
    AnnotationDot,
    AnnularSector,
    Annulus,
    ApplyMatrix,
    Arc,
    ArcBetweenPoints,
    ArcBrace,
    ArcPolygon,
    ArcPolygonFromArcs,
    Arrow,
    ArrowCircleFilledTip,
    ArrowCircleTip,
    ArrowSquareFilledTip,
    ArrowSquareTip,
    ArrowTriangleFilledTip,
    ArrowTriangleTip,
    ArrowVectorField,
    Axes,
    BackgroundRectangle,
    Brace,
    BraceBetweenPoints,
    Circle,
    ClockwiseTransform,
    Code,
    ConvexHull,
    CounterclockwiseTransform,
    Create,
    Cross,
    CubicBezier,
    CurvedArrow,
    CurvedDoubleArrow,
    Cutout,
    DashedLine,
    DashedVMobject,
    DecimalNumber,
    DiGraph,
    Difference,
    Dot,
    DoubleArrow,
    Elbow,
    Ellipse,
    Exclusion,
    FadeIn,
    FadeOut,
    FullScreenRectangle,
    FunctionGraph,
    Graph,
    GrowFromCenter,
    GrowFromPoint,
    Integer,
    Intersection,
    Line,
    MathTex,
    MoveToTarget,
    NumberLine,
    NumberPlane,
    ParametricFunction,
    Point,
    Polygon,
    Polygram,
    Rectangle,
    RegularPolygon,
    RegularPolygram,
    ReplacementTransform,
    Restore,
    RightAngle,
    Rotate,
    RoundedRectangle,
    SampleSpace,
    ScaleInPlace,
    ScreenRectangle,
    Sector,
    ShrinkToCenter,
    SpinInFromNothing,
    Square,
    Star,
    StealthTip,
    SurroundingRectangle,
    TangentLine,
    TangentialArc,
    Tex,
    Text,
    Transform,
    Triangle,
    Uncreate,
    Underline,
    Union,
    UnitInterval,
    Scene,
    Vector,
    VectorizedPoint,
    config,
)
from manim.utils.rate_functions import (
    double_smooth,
    ease_in_back,
    ease_in_bounce,
    ease_in_circ,
    ease_in_cubic,
    ease_in_elastic,
    ease_in_expo,
    ease_in_out_back,
    ease_in_out_bounce,
    ease_in_out_circ,
    ease_in_out_elastic,
    ease_in_out_expo,
    ease_in_out_quart,
    ease_in_out_quint,
    ease_in_out_sine,
    ease_in_quad,
    ease_in_quart,
    ease_in_quint,
    ease_in_sine,
    ease_out_back,
    ease_out_bounce,
    ease_out_circ,
    ease_out_elastic,
    ease_out_quart,
    ease_out_quint,
    ease_out_sine,
    exponential_decay,
    linear,
    lingering,
    rush_from,
    rush_into,
    running_start,
    slow_into,
    smooth,
    smoothererstep,
    smootherstep,
    smoothstep,
    there_and_back,
    there_and_back_with_pause,
    wiggle,
)
from manim.utils.space_ops import angle_of_vector, midpoint, normalize, rotate_vector, shoelace

config.pixel_width = 854
config.pixel_height = 480
config.frame_rate = 15
config.frame_height = 8
config.background_color = BLACK
config.verbosity = "ERROR"


def colour(c):
    if c is None:
        return [0.0, 0.0, 0.0]
    rgb = c.to_rgb()
    return [float(rgb[0]), float(rgb[1]), float(rgb[2])]


def leaf(mob):
    return {
        "points": [[float(p[0]), float(p[1])] for p in mob.points],
        "fill": colour(getattr(mob, "fill_color", None)),
        "fillOpacity": float(getattr(mob, "fill_opacity", 0) or 0),
        "stroke": colour(getattr(mob, "stroke_color", None)),
        "strokeOpacity": float(mob.get_stroke_opacity()) if hasattr(mob, "get_stroke_opacity") else float(getattr(mob, "stroke_opacity", 0) or 0),
        "strokeWidth": float(getattr(mob, "stroke_width", 0) or 0),
        "closed": bool(mob.is_closed()) if hasattr(mob, "is_closed") else False,
    }


def leaves(mob):
    out = []
    for part in mob.get_family():
        if len(getattr(part, "points", [])) == 0:
            continue
        if type(part).__name__ == "Point":
            out.append(
                {
                    "points": [[float(part.points[0][0]), float(part.points[0][1])]],
                    "fill": [0.0, 0.0, 0.0],
                    "fillOpacity": 0.0,
                    "stroke": colour(part.color),
                    "strokeOpacity": 1.0,
                    "strokeWidth": float(part.stroke_width),
                    "closed": False,
                }
            )
            continue
        out.append(leaf(part))
    return out


def run(make):
    try:
        return make()
    except Exception as e:
        return {"error": f"{type(e).__name__}: {e}", "trace": traceback.format_exc()[-800:]}


def sq(dx=0):
    square = Square(side_length=2, color=WHITE)
    if dx:
        square.shift([dx, 0, 0])
    return square


layout = {0: [-1, 0, 0], 1: [1, 0, 0], 2: [0, 1, 0]}
edges = [(0, 1), (1, 2), (2, 0)]

stills = {
    "Square": lambda: sq(),
    "Rectangle": lambda: Rectangle(width=4, height=2, color=WHITE),
    "Line": lambda: Line([-1, 0, 0], [1, 0, 0], color=WHITE),
    "Arc": lambda: Arc(radius=1, start_angle=0, angle=math.pi / 2, color=WHITE),
    "Ellipse": lambda: Ellipse(width=2, height=1, color=WHITE),
    "Dot": lambda: Dot(radius=0.08, color=WHITE),
    "Triangle": lambda: Triangle(color=WHITE),
    "RegularPolygon": lambda: RegularPolygon(n=6, color=WHITE),
    "Polygon": lambda: Polygon([-1, 0, 0], [1, 0, 0], [0, 1, 0], color=WHITE),
    "Arrow": lambda: Arrow([-1, 0, 0], [1, 0, 0], color=WHITE),
    "Circle": lambda: Circle(radius=1, color=WHITE),
    "Annulus": lambda: Annulus(color=WHITE),
    "AnnularSector": lambda: AnnularSector(color=WHITE),
    "Sector": lambda: Sector(color=WHITE),
    "DoubleArrow": lambda: DoubleArrow(),
    "Vector": lambda: Vector(RIGHT, color=WHITE),
    "CurvedArrow": lambda: CurvedArrow([-1, 0, 0], [1, 0, 0], color=WHITE),
    "CurvedDoubleArrow": lambda: CurvedDoubleArrow([-1, 0, 0], [1, 0, 0], color=WHITE),
    "RoundedRectangle": lambda: RoundedRectangle(color=WHITE),
    "Star": lambda: Star(color=WHITE),
    "RegularPolygram": lambda: RegularPolygram(5, color=WHITE),
    "Elbow": lambda: Elbow(color=WHITE),
    "DashedLine": lambda: DashedLine([-1, 0, 0], [1, 0, 0], color=WHITE),
    "ArcBetweenPoints": lambda: ArcBetweenPoints([-1, 0, 0], [1, 0, 0], color=WHITE),
    "CubicBezier": lambda: CubicBezier([0, 0, 0], [1, 1, 0], [2, -1, 0], [3, 0, 0], color=WHITE),
    "AnnotationDot": lambda: AnnotationDot(),
    "ScreenRectangle": lambda: ScreenRectangle(color=WHITE),
    "FullScreenRectangle": lambda: FullScreenRectangle(color=WHITE),
    "VectorizedPoint": lambda: VectorizedPoint(),
    "Polygram": lambda: Polygram([[-1, 0, 0], [1, 0, 0], [0, 1, 0]], color=WHITE),
    "ConvexHull": lambda: ConvexHull([-1, 0, 0], [1, 0, 0], [0, 1, 0], [0.2, -0.5, 0], [1, 1, 0], color=WHITE),
    "Cross": lambda: Cross(color=WHITE),
    "RightAngle": lambda: RightAngle(Line(ORIGIN, RIGHT), Line(ORIGIN, UP), color=WHITE),
    "DashedVMobject": lambda: DashedVMobject(Line([-1, 0, 0], [1, 0, 0], color=WHITE)),
    "SurroundingRectangle": lambda: SurroundingRectangle(sq()),
    "BackgroundRectangle": lambda: BackgroundRectangle(sq()),
    "Union": lambda: Union(sq(-0.3), sq(0.3), color=WHITE),
    "ArrowTriangleTip": lambda: ArrowTriangleTip(color=WHITE),
    "ArrowTriangleFilledTip": lambda: ArrowTriangleFilledTip(color=WHITE),
    "ArrowCircleTip": lambda: ArrowCircleTip(color=WHITE),
    "ArrowCircleFilledTip": lambda: ArrowCircleFilledTip(color=WHITE),
    "ArrowSquareTip": lambda: ArrowSquareTip(color=WHITE),
    "ArrowSquareFilledTip": lambda: ArrowSquareFilledTip(color=WHITE),
    "StealthTip": lambda: StealthTip(color=WHITE),
    "ArcPolygon": lambda: ArcPolygon([-1, 0, 0], [1, 0, 0], [0, 1, 0], color=WHITE),
    "ArcPolygonFromArcs": lambda: ArcPolygonFromArcs(
        Arc(radius=1, start_angle=0, angle=1, color=WHITE),
        Arc(radius=1, start_angle=2, angle=1, color=WHITE),
        color=WHITE,
    ),
    "TangentialArc": lambda: TangentialArc(Line(ORIGIN, RIGHT), Line(ORIGIN, UP), 1, color=WHITE),
    "TangentLine": lambda: TangentLine(Arc(radius=1, color=WHITE), 0.25, color=WHITE),
    "Angle": lambda: Angle(Line(ORIGIN, RIGHT), Line(ORIGIN, UP), color=WHITE),
    "Brace": lambda: Brace(sq(), DOWN),
    "BraceBetweenPoints": lambda: BraceBetweenPoints([-1, 0, 0], [1, 0, 0], UP),
    "ArcBrace": lambda: ArcBrace(),
    "Cutout": lambda: Cutout(sq(), Square(side_length=1, color=WHITE).shift([0.2, 0, 0]), color=WHITE),
    "Difference": lambda: Difference(sq(-0.3), sq(0.3), color=WHITE),
    "Intersection": lambda: Intersection(sq(-0.3), sq(0.3), color=WHITE),
    "Exclusion": lambda: Exclusion(sq(-0.3), sq(0.3), color=WHITE),
    "FunctionGraph": lambda: FunctionGraph(lambda x: x * x, x_range=[-1, 1], color=WHITE),
    "ParametricFunction": lambda: ParametricFunction(lambda t: np.array([t, t * t, 0.0]), t_range=[0, 1], color=WHITE),
    "NumberLine": lambda: NumberLine(x_range=[-2, 2, 1], color=WHITE),
    "Axes": lambda: Axes(x_range=[-2, 2, 1], y_range=[-2, 2, 1], color=WHITE),
    "Underline": lambda: Underline(sq(), color=WHITE),
    "SampleSpace": lambda: SampleSpace(),
    "Point": lambda: Point([1, 0, 0], color=WHITE),
    "Graph": lambda: Graph([0, 1, 2], edges, layout=layout),
    "DiGraph": lambda: DiGraph([0, 1, 2], edges, layout=layout),
    "ArrowVectorField": lambda: ArrowVectorField(lambda p: p, x_range=[-1, 1, 1], y_range=[-1, 1, 1]),
    "UnitInterval": lambda: UnitInterval(color=WHITE),
    "NumberPlane": lambda: NumberPlane(x_range=[-2, 2, 1], y_range=[-2, 2, 1]),
    "shift": lambda: sq().shift(RIGHT),
    "scale": lambda: sq().scale(0.5),
    "rotate": lambda: sq().rotate(math.pi / 2),
    "nextTo": lambda: sq().next_to(Square(side_length=1, color=WHITE), UP),
    "flip": lambda: sq().flip(UP),
}


def sample(make):
    mob = sq()
    anim = make(mob)
    anim.begin()
    frames = []
    for k in range(15):
        anim.interpolate((k + 1) / 15)
        if len(mob.points) == 0:
            frames.append({"leaves": 0})
            continue
        p = mob.points[0]
        frames.append(
            {
                "n": int(len(mob.points)),
                "p0": [float(p[0]), float(p[1])],
                "strokeOpacity": float(mob.get_stroke_opacity()),
            }
        )
    return frames


def shifted():
    return sq().shift(RIGHT)


anims = {
    "Create": lambda: sample(lambda m: Create(m)),
    "FadeOut": lambda: sample(lambda m: FadeOut(m)),
    "Uncreate": lambda: sample(lambda m: Uncreate(m)),
    "GrowFromCenter": lambda: sample(lambda m: GrowFromCenter(m)),
    "Rotate": lambda: sample(lambda m: Rotate(m, angle=math.pi / 2)),
    "FadeIn": lambda: sample(lambda m: FadeIn(m)),
    "ShrinkToCenter": lambda: sample(lambda m: ShrinkToCenter(m)),
    "ScaleInPlace": lambda: sample(lambda m: ScaleInPlace(m, scale_factor=0.5)),
    "Transform": lambda: sample(lambda m: Transform(m, shifted())),
    "ReplacementTransform": lambda: sample(lambda m: ReplacementTransform(m, shifted())),
    "SpinInFromNothing": lambda: sample(lambda m: SpinInFromNothing(m)),
    "ClockwiseTransform": lambda: sample(lambda m: ClockwiseTransform(m, shifted())),
    "CounterclockwiseTransform": lambda: sample(lambda m: CounterclockwiseTransform(m, shifted())),
    "GrowFromPoint": lambda: sample(lambda m: GrowFromPoint(m, [1, 0, 0])),
    "ApplyMatrix": lambda: sample(lambda m: ApplyMatrix([[1, 0.5], [0, 1]], m, run_time=1)),
    "MoveToTarget": lambda: sample(move_to_target),
    "Restore": lambda: sample(restore),
}


def move_to_target(m):
    m.generate_target()
    m.target.shift(RIGHT)
    return MoveToTarget(m)


def restore(m):
    m.save_state()
    m.shift(RIGHT)
    return Restore(m)


def box(mob):
    c = mob.get_center()
    return {"center": [float(c[0]), float(c[1])], "width": float(mob.width), "height": float(mob.height)}


boxes = {
    "Text": lambda: box(Text("hello", color=WHITE)),
    "MathTex": lambda: box(MathTex("x^2", color=WHITE)),
    "Tex": lambda: box(Tex("hello", color=WHITE)),
    "Code": lambda: box(Code(code_string="print(1)", language="python")),
    "DecimalNumber": lambda: box(DecimalNumber(3.5, color=WHITE)),
    "Integer": lambda: box(Integer(12, color=WHITE)),
}

ts = [0, 0.25, 0.5, 0.75, 1]
rate_fns = {
    "linear": linear,
    "smooth": smooth,
    "rushInto": rush_into,
    "rushFrom": rush_from,
    "slowInto": slow_into,
    "doubleSmooth": double_smooth,
    "thereAndBack": there_and_back,
    "thereAndBackWithPause": there_and_back_with_pause,
    "smoothstep": smoothstep,
    "smootherstep": smootherstep,
    "smoothererstep": smoothererstep,
    "runningStart": running_start,
    "wiggle": wiggle,
    "lingering": lingering,
    "exponentialDecay": exponential_decay,
    "easeInSine": ease_in_sine,
    "easeOutSine": ease_out_sine,
    "easeInOutSine": ease_in_out_sine,
    "easeInQuad": ease_in_quad,
    "easeInCubic": ease_in_cubic,
    "easeInExpo": ease_in_expo,
    "easeInCirc": ease_in_circ,
    "easeInBack": ease_in_back,
    "easeInElastic": ease_in_elastic,
    "easeInBounce": ease_in_bounce,
    "easeOutBounce": ease_out_bounce,
    "easeInOutBounce": ease_in_out_bounce,
    "easeInQuart": ease_in_quart,
    "easeOutQuart": ease_out_quart,
    "easeInOutQuart": ease_in_out_quart,
    "easeInQuint": ease_in_quint,
    "easeOutQuint": ease_out_quint,
    "easeInOutQuint": ease_in_out_quint,
    "easeInOutExpo": ease_in_out_expo,
    "easeOutCirc": ease_out_circ,
    "easeInOutCirc": ease_in_out_circ,
    "easeOutBack": ease_out_back,
    "easeInOutBack": ease_in_out_back,
    "easeOutElastic": ease_out_elastic,
    "easeInOutElastic": ease_in_out_elastic,
}

report = {
    "stills": {name: run(lambda make=make: leaves(make())) for name, make in stills.items()},
    "anims": {name: run(make) for name, make in anims.items()},
    "boxes": {name: run(make) for name, make in boxes.items()},
    "rates": {name: [float(fn(t)) for t in ts] for name, fn in rate_fns.items()},
    "helpers": {
        "rotateVector": [float(x) for x in rotate_vector([1, 0, 0], math.pi / 2)[:2]],
        "angleOfVector": float(angle_of_vector([1, 1, 0])),
        "normalize": [float(x) for x in normalize([3, 4, 0])[:2]],
        "midpoint": [float(x) for x in midpoint([-1, 0, 0], [1, 2, 0])[:2]],
        "shoelace": float(shoelace(np.array([[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]]))),
    },
}

PIXELS = [
    "Square",
    "Rectangle",
    "Line",
    "Arc",
    "Triangle",
    "RegularPolygon",
    "Polygon",
    "Arrow",
    "Vector",
    "CurvedArrow",
    "RoundedRectangle",
    "Elbow",
    "DashedLine",
    "ArcBetweenPoints",
    "CubicBezier",
    "ScreenRectangle",
    "FullScreenRectangle",
    "Cross",
    "RightAngle",
    "DashedVMobject",
    "BackgroundRectangle",
    "ArrowTriangleTip",
    "ArrowTriangleFilledTip",
    "ArrowSquareTip",
    "ArrowSquareFilledTip",
    "StealthTip",
    "ArcPolygon",
    "TangentLine",
    "Angle",
    "Brace",
    "BraceBetweenPoints",
    "ArcBrace",
    "Cutout",
    "FunctionGraph",
    "NumberLine",
    "Point",
]


def render_pixels(directory):
    config.write_to_movie = False
    config.save_last_frame = True
    config.format = "png"
    config.media_dir = directory
    config.disable_caching = True

    def scene(name, mob):
        class Still(Scene):
            def construct(self):
                self.add(mob)

        Still.__name__ = name
        return Still

    for name in PIXELS:
        scene(name, stills[name]()).render()


with open(sys.argv[1], "w") as f:
    json.dump(report, f)
if len(sys.argv) > 2:
    render_pixels(sys.argv[2])
print("ok")
