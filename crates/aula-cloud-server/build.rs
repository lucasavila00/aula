//! `sqlx::migrate!` puts the file of the tables in the program: a change of the file builds it again.

fn main() {
    println!("cargo:rerun-if-changed=migrations");
}
