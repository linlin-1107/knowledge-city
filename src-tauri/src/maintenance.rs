//! 烛龙「子时」维护：星光衰减 + 日志（首日可按小时触发演示）

use rusqlite::params;

/// 单日衰减因子 exp(-λ)，λ=0.03；返回受影响的行数（SQLite execute）
pub fn decay_starlight(conn: &rusqlite::Connection) -> Result<usize, rusqlite::Error> {
    let factor = (-0.03_f64).exp();
    conn.execute(
        "UPDATE buildings SET starlight = starlight * ?1 WHERE starlight > 1e-12",
        params![factor],
    )
}

pub fn log_maintenance(conn: &rusqlite::Connection, detail: &str) -> Result<(), rusqlite::Error> {
    let now = chrono::Utc::now().timestamp();
    conn.execute(
        "INSERT INTO maintenance_log(run_at, detail) VALUES (?1, ?2)",
        params![now, detail],
    )?;
    Ok(())
}
