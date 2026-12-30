//! The table of the routes of an app: [`routes!`](crate::inertia::routes!), and what each row is.

use axum::http::Method;

/// The methods of an endpoint that takes each one: its handler gives the refusal.
pub const ANY: &[Method] = &[];

/// The `max_body` of an endpoint that gives the body to a program that reads it as it comes.
pub const UNLIMITED: usize = usize::MAX;

/// Who can keep the answer of a row.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Cache {
    /// Each cache, so the CDN too. It compiles only for a row that needs no sign-in.
    CdnAndBrowser,
    /// Only the browser: another person needs their own sign-in or token.
    BrowserOnly,
    /// No cache: it is private, or it changes.
    Nobody,
}

/// What a row does.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    /// It shows a page of the web app.
    Page,
    /// It changes something from a page of the web app.
    Action,
    /// Each other thing.
    Endpoint,
}

/// A row as data. `N` is the name of a row and `W` is who can ask: both are types of the app.
pub struct Route<N: 'static, W: 'static> {
    /// The name of its constant.
    pub name: N,
    /// What it does.
    pub kind: Kind,
    /// [`ANY`]: each method.
    pub methods: &'static [Method],
    /// The pattern of the path.
    pub path: &'static str,
    /// Who can ask.
    pub who: W,
    /// Who can keep the answer.
    pub cache: Cache,
}

/// A row with no `needs`: `Self` is `Who`, and not a `who` that waits for its value.
#[doc(hidden)]
#[diagnostic::on_unimplemented(
    message = "the row `{Row}` has no `needs: …`, and the `who` of its scope needs one"
)]
pub trait NeedsNothing<Row, Who> {}

impl<Row, Who> NeedsNothing<Row, Who> for Who {}

/// A row with `needs`: `Self` makes `Who` of the value.
#[doc(hidden)]
#[diagnostic::on_unimplemented(
    message = "the row `{Row}` has a `needs: …` that the `who` of its scope does not take"
)]
pub trait Needs<Row, Value, Who> {}

#[diagnostic::do_not_recommend]
impl<Row, Value, Who, Make: Fn(Value) -> Who> Needs<Row, Value, Who> for Make {}

/// Gives the error of a row that has no `needs` and must have one.
#[doc(hidden)]
pub const fn needs_nothing<Row, Who, Given: NeedsNothing<Row, Who>>(_: &Given) {}

/// Gives the error of a row that has a wrong `needs`.
#[doc(hidden)]
pub const fn needs<Row, Who, Value, Make: Needs<Row, Value, Who>>(_: &Value, _: &Make) {}

/// Makes the routes of an app from its table.
///
/// ```text
/// scope who: Person, cache: Nobody {
///     page "/drafts/{id}" => DRAFT(path: DraftPath, query: DraftQuery) -> DraftProps;
///     action "/actions/draft/close" => CLOSE_DRAFT(body: CloseDraft);
///     get | post "/drafts/{id}/notes" => NOTES(path: DraftPath), max_body: 1 << 10;
/// }
/// ```
///
/// A scope says who can ask for its rows, and who can keep their answers ([`Cache`]). A row has its verb and its path,
/// then the signature of its handler: the name of the row, what the handler reads, and the props that it gives.
///
/// | Verb | Methods | What the row is | What its handler reads |
/// | --- | --- | --- | --- |
/// | `page` | GET, HEAD | A page of the web app. It gives props. | `path`, `query` |
/// | `action` | POST | A change that a page asks for | `body`. The guard reads the `path`. |
/// | `get`, `post`, `get \| post`, `get \| options` | Those. `get` is GET and HEAD. | An endpoint: each other thing | `path` |
/// | `any` | Each one: the handler gives the refusal. | An endpoint | `path` |
///
/// | At the end of a row | What it says |
/// | --- | --- |
/// | `needs: …` | The value in the `who` of the scope, for example the right of an admin. A `who` with no value has none. |
/// | `max_body: …` | The most bytes of the body that the handler of an endpoint reads. Without it, the handler gets no body. |
///
/// The module of the table has these three names in scope:
///
/// | Name | What it is |
/// | --- | --- |
/// | `who` | A module with a type for each `who` of the scopes. The server has the guard of each one ([`Lets`](crate::inertia::Lets)). |
/// | `Who` | The same as an enum, with `const fn needs_no_sign_in(&self) -> bool` |
/// | `Declaration` | It writes the declaration of the client: `page::<Path, Query>(path, component)` and `action::<Body>(path)` |
///
/// The table makes a constant for each row, for its links. It also makes `Name`, `ROUTES`, `Handlers`, `is_page`, `cache`,
/// `declare_pages` and `declare_actions`.
///
/// A CDN gives the file that it got for one person to each other person. So a scope that needs a sign-in cannot have
/// `cache: CdnAndBrowser`:
///
/// ```compile_fail,E0080
/// # pub struct Declaration;
/// # pub mod who { pub struct Person; }
/// # pub enum Who { Person }
/// # impl Who { const fn needs_no_sign_in(&self) -> bool { false } }
/// aula_cloud_contract::routes! {
///     scope who: Person, cache: CdnAndBrowser {
///         get "/report" => REPORT();
///     }
/// }
/// # fn main() {}
/// ```
#[macro_export]
macro_rules! routes {
    // The type of what a handler reads.
    (@type) => { () };
    (@type $type:ident) => { $type };

    // The type that a row must have.
    (@required $name:ident, $what:literal) => {
        compile_error!(concat!(stringify!($name), " needs ", $what))
    };
    (@required $name:ident, $what:literal, $type:ident) => { $type };
    // What a row cannot have.
    (@refused $name:ident) => {};
    (@refused $name:ident $($what:tt)+) => {
        compile_error!(concat!(stringify!($name), " cannot have `", stringify!($($what)+), "`"));
    };

    (@methods page) => { $crate::routes!(@methods get) };
    (@methods action) => { &[$crate::inertia::Method::POST] };
    (@methods get) => { &[$crate::inertia::Method::GET, $crate::inertia::Method::HEAD] };
    (@methods post) => { &[$crate::inertia::Method::POST] };
    (@methods get | post) => {
        &[$crate::inertia::Method::GET, $crate::inertia::Method::HEAD, $crate::inertia::Method::POST]
    };
    (@methods get | options) => {
        &[$crate::inertia::Method::GET, $crate::inertia::Method::HEAD, $crate::inertia::Method::OPTIONS]
    };
    (@methods any) => { $crate::inertia::ANY };

    (@needs $name:ident, $who:ident) => {
        $crate::inertia::needs_nothing::<$name, who::$who, _>(&who::$who);
    };
    (@needs $name:ident, $who:ident, $needs:expr) => {
        $crate::inertia::needs::<$name, who::$who, _, _>(&$needs, &who::$who);
    };

    // The code for a page, for an action or for an endpoint.
    (@kind page: { $($page:tt)* } { $($action:tt)* } { $($endpoint:tt)* }) => { $($page)* };
    (@kind action: { $($page:tt)* } { $($action:tt)* } { $($endpoint:tt)* }) => { $($action)* };
    (@kind $($verb:ident)|+: { $($page:tt)* } { $($action:tt)* } { $($endpoint:tt)* }) => {
        $($endpoint)*
    };

    ($(scope who: $who:ident, cache: $cache:ident { $(
        $($verb:ident)|+ $path:literal => $name:ident(
            $(path: $params:ident)? $(,)? $(query: $query:ident)? $(body: $body:ident)?
        ) $(-> $props:ident)?
            $(, needs: $needs:expr)? $(, max_body: $max_body:expr)?;
    )* })*) => {
        // First, because these errors name the row.
        $($(#[allow(non_camel_case_types, clippy::upper_case_acronyms, reason = "an error shows the name of the row")]
        const _: () = {
            struct $name;
            $crate::routes! { @needs $name, $who $(, $needs)? }
        };)*)*

        $($(const _: () = {
            let row = &ROUTES[Name::$name as usize];
            assert!(
                matches!(row.kind, $crate::inertia::Kind::Endpoint)
                    || matches!(row.cache, $crate::inertia::Cache::Nobody),
                concat!(stringify!($name), ": nobody can keep a page or the answer of an action"),
            );
            assert!(
                row.who.needs_no_sign_in()
                    || !matches!(row.cache, $crate::inertia::Cache::CdnAndBrowser),
                concat!(stringify!($name), ": a CDN can keep only an answer that needs no sign-in"),
            );
        };)*)*

        $($($crate::routes! { @kind $($verb)|+:
            {
                $crate::routes! { @refused $name $(body: $body)? $(max_body: $max_body)? }
                #[doc = concat!("`", $path, "`")]
                pub const $name: $crate::inertia::Page<
                    $crate::routes!(@type $($params)?),
                    $crate::routes!(@type $($query)?),
                    $crate::routes!(@required $name, "`-> <Props>`" $(, $props)?),
                    who::$who,
                > = $crate::inertia::Page::new($path, who::$who $(($needs))?);
            }
            {
                $crate::routes! { @refused $name
                    $(query: $query)? $(-> $props)? $(max_body: $max_body)? }
                #[doc = concat!("`", $path, "`")]
                pub const $name: $crate::inertia::Action<
                    $crate::routes!(@type $($params)?),
                    $crate::routes!(@required $name, "`(body: …)`" $(, $body)?),
                    who::$who,
                > =
                    $crate::inertia::Action::new($path, who::$who $(($needs))?);
            }
            {
                $crate::routes! { @refused $name $(query: $query)? $(body: $body)? $(-> $props)? }
                #[doc = concat!("`", $path, "`")]
                pub const $name: $crate::inertia::Endpoint<$crate::routes!(@type $($params)?), who::$who> =
                    $crate::inertia::Endpoint::new(
                        $crate::routes!(@methods $($verb)|+),
                        $path,
                        who::$who $(($needs))?,
                        0 $(+ $max_body)?,
                    );
            }
        })*)*

        /// The name of a row.
        #[derive(Clone, Copy, Debug, PartialEq, Eq)]
        #[allow(non_camel_case_types, clippy::upper_case_acronyms, reason = "a name is that of the constant of its row")]
        pub enum Name { $($(#[doc = concat!("`", $path, "`")] $name,)*)* }

        /// Each row, in the order of the match.
        pub static ROUTES: &[$crate::inertia::Route<Name, Who>] = &[$($($crate::inertia::Route {
            name: Name::$name,
            kind: $crate::routes!(@kind $($verb)|+:
                { $crate::inertia::Kind::Page } { $crate::inertia::Kind::Action } { $crate::inertia::Kind::Endpoint }),
            methods: $crate::routes!(@methods $($verb)|+),
            path: $path,
            who: Who::$who $(($needs))?,
            cache: $crate::inertia::Cache::$cache,
        },)*)*];

        /// The handler of each row. A row with no handler does not compile.
        #[expect(non_snake_case, reason = "a field has the name of its row")]
        pub struct Handlers<A: $crate::inertia::App $(+ $crate::inertia::Lets<who::$who>)*> { $($(
            #[doc = concat!("`", $path, "`")]
            pub $name: $crate::routes!(@kind $($verb)|+:
                { $crate::inertia::PageHandler<
                    A,
                    <A as $crate::inertia::Lets<who::$who>>::Asker,
                    $crate::routes!(@type $($params)?),
                    $crate::routes!(@type $($query)?),
                    $crate::routes!(@required $name, "`-> <Props>`" $(, $props)?),
                > }
                { $crate::inertia::ActionHandler<A, <A as $crate::inertia::Lets<who::$who>>::Asker, $crate::routes!(@required $name, "`(body: …)`" $(, $body)?)> }
                { $crate::inertia::EndpointHandler<
                    A,
                    <A as $crate::inertia::Lets<who::$who>>::Asker,
                    $crate::routes!(@type $($params)?),
                > }),
        )*)* }

        impl<A: $crate::inertia::App $(+ $crate::inertia::Lets<who::$who>)*> Handlers<A> {
            /// The table of the routes.
            #[must_use]
            pub fn table(self) -> $crate::inertia::Inertia<A> {
                let table = $crate::inertia::Inertia::new();
                $($(let table = $crate::routes!(@kind $($verb)|+:
                    { table.page($name, self.$name) }
                    { table.action($name, self.$name) }
                    { table.endpoint($name, self.$name) });)*)*
                table
            }
        }

        /// Whether `path` is the path of a page.
        #[must_use]
        pub fn is_page(path: &str) -> bool {
            $($($crate::routes! { @kind $($verb)|+:
                { if $name.read(path).is_some() { return true; } } {} {}
            })*)*
            false
        }

        /// Who can keep the answer at `path`.
        #[must_use]
        pub fn cache(path: &str) -> $crate::inertia::Cache {
            $($($crate::routes! { @kind $($verb)|+:
                {} {} { if $name.read(path).is_some() { return $crate::inertia::Cache::$cache; } }
            })*)*
            $crate::inertia::Cache::Nobody
        }

        pub(crate) fn declare_pages(declaration: &mut Declaration) {
            $($($crate::routes! { @kind $($verb)|+:
                { declaration.page::<
                    $crate::routes!(@type $($params)?),
                    $crate::routes!(@type $($query)?),
                >($path, <$crate::routes!(@required $name, "`-> <Props>`" $(, $props)?) as $crate::inertia::Props>::COMPONENT); } {} {}
            })*)*
        }

        pub(crate) fn declare_actions(declaration: &mut Declaration) {
            $($($crate::routes! { @kind $($verb)|+:
                {} { declaration.action::<$crate::routes!(@required $name, "`(body: …)`" $(, $body)?)>($path); } {}
            })*)*
        }
    };
}
