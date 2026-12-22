"""Manim CE side of the parity cases. Writes one JSON file (argv[1]).

Camera, when a case renders: 854×480, 60 fps, frame height 8, background black.
`ConvexHull` order is not in this file: Python randomizes it (`PYTHONHASHSEED`).
"""

import json
import math
import sys
import traceback

import numpy as np
from manim import (
    BLACK,
    BLUE,
    DOWN,
    LEFT,
    ORIGIN,
    RIGHT,
    UP,
    WHITE,
    Angle,
    AnnotationDot,
    AnnularSector,
    Annulus,
    ApplyMatrix,
    ApplyMethod,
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
    ComplexValueTracker,
    ConvexHull,
    CounterclockwiseTransform,
    Create,
    CurvesAsSubmobjects,
    FadeTransformPieces,
    Cross,
    CubicBezier,
    CurvedArrow,
    CurvedDoubleArrow,
    Cutout,
    DashedLine,
    DashedVMobject,
    ChangingDecimal,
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
    Mobject1D,
    Mobject2D,
    MoveToTarget,
    NumberLine,
    NumberPlane,
    ParametricFunction,
    PGroup,
    PMobject,
    Point,
    PointCloudDot,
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
    UpdateFromFunc,
    Scene,
    Vector,
    VectorField,
    VectorizedPoint,
    VGroup,
    VMobject,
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
    squish_rate_func,
    there_and_back,
    there_and_back_with_pause,
    wiggle,
)
from manim.animation.updaters.mobject_update_utils import turn_animation_into_updater
from manim.utils.bezier import (
    bezier_remap,
    get_smooth_cubic_bezier_handle_points,
    integer_interpolate,
    inverse_interpolate,
    is_closed,
    match_interpolate,
    mid,
    point_lies_on_bezier,
    proportions_along_bezier_curve_for_point,
    split_bezier,
    subdivide_bezier,
)
from manim.utils.color import (
    color_to_int_rgb,
    color_to_int_rgba,
    color_to_rgb,
    color_to_rgba,
    hex_to_rgb,
    rgb_to_color,
    rgb_to_hex,
)
from manim.utils.paths import clockwise_path, counterclockwise_path
from manim.utils.simple_functions import binary_search, sigmoid
from manim.utils.space_ops import (
    R3_to_complex,
    angle_of_vector,
    center_of_mass,
    compass_directions,
    complex_func_to_R3_func,
    complex_to_R3,
    find_intersection,
    get_winding_number,
    line_intersection,
    midpoint,
    normalize,
    perpendicular_bisector,
    rotate_vector,
    shoelace,
    shoelace_direction,
    thick_diagonal,
)

config.pixel_width = 854
config.pixel_height = 480
config.frame_rate = 60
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
    "DashedArrow": lambda: DashedLine([-1, 0, 0], [1, 0, 0], color=WHITE).add_tip(),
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


def sample(make, source=sq):
    mob = source()
    anim = make(mob)
    anim.begin()
    frames = []
    for k in range(60):
        anim.interpolate((k + 1) / 60)
        # A remover (Uncreate, FadeOut) leaves the scene when it ends: Scene.play calls
        # clean_up_from_scene after the last interpolate.
        if len(mob.points) == 0 or (k == 59 and anim.remover):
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
    # A Transform moves point by point: the boolean shape must have Manim's points in order (#471).
    "TransformFromDifference": lambda: sample(
        lambda m: Transform(m, shifted()), lambda: Difference(sq(-0.3), sq(0.3), color=WHITE)
    ),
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


def xy(value):
    """x and y of Manim points, one list. z is the documented two-number point."""
    arr = np.asarray(value, dtype=float)
    if arr.ndim == 0:
        return float(arr)
    if arr.shape[-1] == 3:
        arr = arr[..., :2]
    return [float(item) for item in arr.reshape(-1)]


def P(*coords):
    return np.array([coords[0], coords[1], 0.0])


def xy_center(mob):
    c = mob.get_center()
    return [float(c[0]), float(c[1])]


def played(anim, read, n=15):
    anim.begin()
    out = []
    for k in range(n):
        anim.interpolate((k + 1) / n)
        out.extend(read())
    return out


def motion_numbers():
    """The animations compared after the helpers. A centre is two numbers."""
    square = Square()
    moved = Square()
    number = DecimalNumber(0)
    src = VGroup(Square(), Square().shift(RIGHT * 2))
    dst = VGroup(Circle().shift(RIGHT * 3), Circle().shift(RIGHT * 5))
    # The same scene with the rate t * t (#430): then once more at progress 0.5.
    squared_src = VGroup(Square(), Square().shift(RIGHT * 2))
    squared_dst = VGroup(Circle().shift(RIGHT * 3), Circle().shift(RIGHT * 5))
    squared = FadeTransformPieces(squared_src, squared_dst, rate_func=lambda t: t * t)

    def squared_centres():
        return xy_center(squared_src[0]) + xy_center(squared_src[1])

    squared_frames = played(squared, squared_centres)
    squared.interpolate(0.5)
    squared_frames += squared_centres()
    dot = Square()
    turn_animation_into_updater(ApplyMethod(dot.shift, RIGHT, rate_func=linear, run_time=1))
    updater = []
    for _ in range(16):
        dot.update(1 / 15)
        updater.extend(xy_center(dot) + [float(len(dot.updaters))])
    held = Square()
    turn_animation_into_updater(ApplyMethod(held.shift, RIGHT, rate_func=linear, run_time=1), delay=0.2)
    delayed = []
    for _ in range(4):
        held.update(0.1)
        delayed.extend(xy_center(held))
    curve = VMobject()
    curve.set_points(
        [[0, 0, 0], [1, 1, 0], [2, 1, 0], [3, 0, 0], [3, 0, 0], [4, -1, 0], [5, -1, 0], [6, 0, 0]]
    )
    parts = CurvesAsSubmobjects(curve)
    tracker = ComplexValueTracker(1 + 2j)
    tracker.increment_value(1j)
    incremented = [float(tracker.get_value().real), float(tracker.get_value().imag)]
    tracker.set_value(3)
    return {
        "applyMethod": played(ApplyMethod(square.shift, RIGHT, rate_func=linear), lambda: xy_center(square)),
        "updateFromFunc": played(UpdateFromFunc(moved, lambda m: m.move_to(RIGHT)), lambda: xy_center(moved)),
        "changingDecimal": played(
            ChangingDecimal(number, lambda a: 10 * a, rate_func=linear),
            lambda: [float(number.get_value())],
        ),
        "fadePieces": played(FadeTransformPieces(src, dst), lambda: xy_center(src[0]) + xy_center(src[1])),
        "fadePiecesSquared": squared_frames,
        "updater": updater,
        "updaterDelay": delayed,
        "curves": [float(v) for part in parts for row in part.points[:, :2] for v in row],
        "vgroup": xy_center(Square().shift(LEFT)) + xy_center(Circle().shift(RIGHT)),
        "complex": incremented + [float(tracker.get_value().real), float(tracker.get_value().imag)],
    }


def cloud_numbers():
    """Point centres and the VectorField calls. A point is two numbers."""
    cloud = PointCloudDot(center=[1, 0.5, 0], radius=0.4, density=5, color=BLUE)
    group = PGroup(
        Mobject1D(density=4).add_line([0, 0, 0], [1, 0, 0]),
        Mobject1D(density=4).add_line([0, 0, 0], [0, 1, 0]),
    )
    field = VectorField(lambda p: np.array([1.0, 0.0, 0.0]))
    dot = Dot(ORIGIN)
    field.nudge(dot, 0.5, 1)
    block = Square(side_length=1)
    field.nudge(block, 0.25, 2, True)
    vary = VectorField(lambda p: np.array([p[1], 0.0, 0.0]))
    moved = Dot(np.array([0.0, 1.0, 0.0]))
    vary.nudge(moved, 0.4, 2)
    colored = VectorField(lambda p: np.array([p[0], 0.0, 0.0]))
    single = VectorField(lambda p: RIGHT, color=BLUE)
    empty = Mobject2D()
    return {
        "pmobject": xy(PMobject(color=WHITE).add_points([[0, 0, 0], [1, 0, 0], [0, 1, 0]]).points),
        "line": xy(Mobject1D(density=4).add_line([-1, 0, 0], [1, 0, 0]).points),
        "mobject2d": [float(len(empty.points)), float(empty.density)],
        "cloud": xy(cloud.points),
        "cloudWidth": float(cloud.stroke_width),
        "pgroup": xy(group.submobjects[0].points) + xy(group.submobjects[1].points),
        "shiftFunc": xy(VectorField.shift_func(lambda p: np.array([p[0], 0.0, 0.0]), RIGHT)(np.array([2.0, 3.0, 0.0]))),
        "scaleFunc": xy(VectorField.scale_func(lambda p: np.array([p[0], p[1], 0.0]), 2)(np.array([1.0, 1.0, 0.0]))),
        "colorOrigin": [float(v) for v in colored.pos_to_color(ORIGIN).to_rgb()],
        "colorRight": [float(v) for v in colored.pos_to_color(RIGHT).to_rgb()],
        "singleColor": [float(v) for v in single.color.to_rgb()],
        "nudgeCenter": xy(dot.get_center()),
        "nudgePoints": xy(block.points),
        "nudgeVary": xy(moved.get_center()),
    }


def tip_numbers():
    """The ends, the handles, the angle and the tips of each line-like class with a tip at the
    end and at the start. A DashedLine has no points of its own: its methods read its dashes.
    A NumberLine has no count: aula keeps an empty group for its numbers."""
    lines = {
        "Line": lambda: Line([-2, 0, 0], [2, 0, 0]),
        "DashedLine": lambda: DashedLine([-2, 0, 0], [2, 1, 0]),
        "Arrow": lambda: Arrow([-2, 0, 0], [2, 0, 0]),
        "DoubleArrow": lambda: DoubleArrow([-2, 0, 0], [2, 0, 0]),
        "Vector": lambda: Vector([2, 1, 0]),
        "TangentLine": lambda: TangentLine(Circle(), 0.25),
        "Arc": lambda: Arc(angle=math.pi / 2),
        "CurvedArrow": lambda: CurvedArrow([-1, 0, 0], [1, 0, 0]),
        "NumberLine": lambda: NumberLine(x_range=[-2, 2, 1]),
        "NumberLineTip": lambda: NumberLine(x_range=[-2, 2, 1], include_tip=True),
    }

    def ends(mob):
        out = xy([mob.get_start(), mob.get_end(), mob.get_first_handle(), mob.get_last_handle()])
        out.append(float(mob.angle if isinstance(mob, Arc) else mob.get_angle()))
        if not isinstance(mob, NumberLine):
            out.append(float(len(mob.submobjects)))
        return out

    def no_points(read):
        try:
            read()
        except ValueError:
            return 1.0
        return 0.0

    out = {}
    for name, make in lines.items():
        out[f"ends{name}"] = ends(make())
        for side, at_start in (("End", False), ("Start", True)):
            mob = make().add_tip(at_start=at_start)
            tip = mob.start_tip if at_start else mob.tip
            out[f"tip{side}{name}"] = ends(mob) + xy([tip.tip_point, tip.base])
    dashed = DashedLine([0, 0, 0], [2, 0, 0]).put_start_and_end_on(P(0, 0), P(0, 3))
    out["putStartAndEndOnDashedLine"] = xy([dashed.get_start(), dashed.get_end()])
    popped = DashedLine([-2, 0, 0], [2, 0, 0]).add_tip()
    tip_count = float(len(popped.pop_tips()))
    out["popTipsDashedLine"] = xy([popped.get_start(), popped.get_end()]) + [tip_count]
    group = VGroup(Square())
    out["noPoints"] = [
        no_points(group.get_start),
        no_points(group.get_end),
        no_points(lambda: group.point_from_proportion(0.5)),
        no_points(lambda: DashedLine().point_from_proportion(0.5)),
        no_points(lambda: DashedVMobject(Line()).get_start()),
        no_points(Square().get_start),
    ]
    out["angleCircle"] = [float(Circle().angle), float(Sector(angle=1).angle)]
    return out


def more_helpers():
    cubic = np.array([[0, 0, 0], [1, 2, 0], [3, 1, 0], [4, 0, 0]], dtype=float)
    cubic_b = np.array([[4, 0, 0], [5, 2, 0], [6, -1, 0], [7, 0, 0]], dtype=float)
    opened = np.array([[0, 0, 0], [1, 1, 0], [2, 0, 0], [3, 1, 0]], dtype=float)
    closed = np.array([[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 0]], dtype=float)
    on = np.array([2.0, 1.125, 0.0])
    start = np.array([P(0, 0), P(1, 0)])
    end = np.array([P(0, 2), P(2, 1)])

    def path_at(path):
        return xy([path(start, end, alpha) for alpha in (0, 0.5, 1)])

    def smooth_of(anchors):
        first, second = get_smooth_cubic_bezier_handle_points(anchors)
        return xy(first) + xy(second)

    def squish(fn, a=0.4, b=0.6):
        made = squish_rate_func(fn, a, b)
        return [float(made(t)) for t in ts]

    hit = binary_search(lambda x: x * x, 0.25, 0, 1)
    miss = binary_search(lambda x: x * x, 4, 0, 1)
    square = [P(1, 1), P(-1, 1), P(-1, -1), P(1, -1)]
    shifted = [P(3, 3), P(2, 3), P(2, 2), P(3, 2)]
    return {
        "squishLinear": squish(linear),
        "squishSmooth": squish(smooth),
        "squishWindow": squish(linear, 0.2, 0.8),
        "squishEqual": [float(squish_rate_func(linear, 0.5, 0.5)(t)) for t in (0.2, 0.5, 0.9)],
        "mul": [6.0, 8.0],
        "sigmoid": [float(sigmoid(x)) for x in (-2, -1, 0, 1, 2)],
        "binaryHit": float(hit),
        "binaryMiss": 0 if miss is None else 1,
        "splitHalf": xy(split_bezier(cubic, 0.5)),
        "splitThird": xy(split_bezier(cubic, 0.3)),
        "subdivide2": xy(subdivide_bezier(cubic, 2)),
        "subdivide4": xy(subdivide_bezier(cubic, 4)),
        "remap3": xy(bezier_remap(np.array([cubic, cubic_b]), 3)),
        "integerInterpolate": xy(
            [integer_interpolate(0, 10, alpha) for alpha in (0, 0.25, 0.5, 1)] + [integer_interpolate(3, 7, 0.5)]
        ),
        "midNumbers": float(mid(2, 8)),
        "midPoints": xy(mid(P(0, 0), P(2, 4))),
        "inverseNumbers": float(inverse_interpolate(0, 10, 4)),
        "inversePoints": xy(inverse_interpolate(P(0, 0), P(2, 4), P(1, 2))),
        "matchInterpolate": float(match_interpolate(0, 100, 0, 50, 10)),
        "smoothOpen": smooth_of(opened),
        "smoothClosed": smooth_of(closed),
        "closedYes": 1 if is_closed(closed) else 0,
        "closedNo": 1 if is_closed(opened) else 0,
        "proportionsOn": [float(v) for v in np.ravel(proportions_along_bezier_curve_for_point(on, cubic))],
        "proportionsOff": [float(len(np.ravel(proportions_along_bezier_curve_for_point(P(2, 5), cubic))))],
        "liesOn": 1 if point_lies_on_bezier(on, cubic) else 0,
        "liesOff": 1 if point_lies_on_bezier(P(2, 5), cubic) else 0,
        "clockwise": path_at(clockwise_path()),
        "counterclockwise": path_at(counterclockwise_path()),
        "thick3": [float(v) for v in np.ravel(thick_diagonal(3))],
        "thick4": [float(v) for v in np.ravel(thick_diagonal(4, 1))],
        "compass4": xy(compass_directions()),
        "compass3": xy(compass_directions(3, UP)),
        "complexToR3": xy(complex_to_R3(1 + 2j)),
        "R3ToComplex": [float(R3_to_complex([1, 2, 0]).real), float(R3_to_complex([1, 2, 0]).imag)],
        "complexFunc": xy(complex_func_to_R3_func(lambda z: z * z)(P(1, 1))),
        "centerOfMass": xy(center_of_mass(np.array([P(0, 0), P(2, 0), P(2, 2)]))),
        "findIntersection": xy(
            find_intersection(
                [P(0, 0), P(1, 1)],
                [P(1, 0), P(1, 1)],
                [P(0, 1), P(0, 2)],
                [P(0, -1), P(1, 0)],
            )
        ),
        "lineIntersection": xy(line_intersection([P(0, 0), P(2, 2)], [P(0, 2), P(2, 0)])),
        "windingSquare": float(get_winding_number(square)),
        "windingShifted": float(get_winding_number(shifted)),
        "directionCcw": 1
        if shoelace_direction(np.array([[1, 1], [-1, 1], [-1, -1], [1, -1]], dtype=float)) == "CCW"
        else 0,
        "directionCw": 1
        if shoelace_direction(np.array([[1, 1], [1, -1], [-1, -1], [-1, 1]], dtype=float)) == "CW"
        else 0,
        "bisectorAxis": xy(perpendicular_bisector([P(-1, 0), P(1, 0)])),
        "bisectorDiagonal": xy(perpendicular_bisector([P(0, 0), P(1, 1)])),
        "rgbBlue": [float(v) for v in color_to_rgb(BLUE)],
        "rgbaBlue": [float(v) for v in color_to_rgba(BLUE, 0.25)],
        "intRgbBlue": [float(v) for v in color_to_int_rgb(BLUE)],
        "intRgbaBlue": [float(v) for v in color_to_int_rgba(BLUE, 0.25)],
        "rgbHex": [float(v) for v in color_to_rgb("#FF8800")],
        "intRgbHex": [float(v) for v in color_to_int_rgb("#FF8800")],
        "rgbToColor": [float(v) for v in hex_to_rgb(rgb_to_color([0.2, 0.4, 0.6]).to_hex())],
        "rgbToHex": [float(v) for v in hex_to_rgb(rgb_to_hex([0.2, 0.4, 0.6]))],
        "hexToRgb": [float(v) for v in hex_to_rgb("#58C4DD")],
        **cloud_numbers(),
        **motion_numbers(),
    }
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
        **more_helpers(),
        **tip_numbers(),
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
    "DashedArrow",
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
    # The test reads the PNGs from `<directory>/images`, with no module folder.
    config.images_dir = directory + "/images"
    config.disable_caching = True

    def scene(name, mob):
        class Still(Scene):
            def construct(self):
                self.add(mob)

        Still.__name__ = name
        return Still

    for name in PIXELS:
        scene(name, stills[name]())().render()


with open(sys.argv[1], "w") as f:
    json.dump(report, f)
if len(sys.argv) > 2:
    render_pixels(sys.argv[2])
print("ok")
