//! `sqlx::migrate!` puts the migration files in the program: a new file builds it again.

fn main() {
    println!("cargo:rerun-if-changed=migrations");
}
