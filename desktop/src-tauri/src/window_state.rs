use std::collections::HashMap;
use std::fs;

use serde::Deserialize;
use tauri::{Manager, PhysicalPosition, PhysicalSize, Runtime, WebviewWindow};
use tauri_plugin_window_state::StateFlags;

/// File written by the window-state plugin so every launch can restore the main window.
pub const WINDOW_STATE_FILENAME: &str = "window-state.json";

/// Remember size, position, maximized and fullscreen. Visibility is left to the app so the
/// main window stays hidden until any monitor fallback has run.
pub fn state_flags() -> StateFlags {
    StateFlags::SIZE | StateFlags::POSITION | StateFlags::MAXIMIZED | StateFlags::FULLSCREEN
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Rect {
    x: i32,
    y: i32,
    width: u32,
    height: u32,
}

impl Rect {
    fn from_monitor(position: (i32, i32), size: (u32, u32)) -> Self {
        Self {
            x: position.0,
            y: position.1,
            width: size.0,
            height: size.1,
        }
    }

    fn contains_point(&self, x: i64, y: i64) -> bool {
        let left = self.x as i64;
        let top = self.y as i64;
        let right = left + self.width as i64;
        let bottom = top + self.height as i64;
        x >= left && x < right && y >= top && y < bottom
    }

    /// Match the window-state plugin's monitor check: a saved window belongs to a monitor when
    /// any of its corners is on that monitor.
    fn intersects_window(&self, window: Rect) -> bool {
        let right = window.x as i64 + window.width as i64;
        let bottom = window.y as i64 + window.height as i64;
        let x = window.x as i64;
        let y = window.y as i64;
        [
            (x, y),
            (right, y),
            (x, bottom),
            (right, bottom),
        ]
        .into_iter()
        .any(|(px, py)| self.contains_point(px, py))
    }
}

#[derive(Clone, Deserialize)]
struct SavedWindowState {
    width: u32,
    height: u32,
    x: i32,
    y: i32,
    #[serde(default)]
    prev_x: i32,
    #[serde(default)]
    prev_y: i32,
    #[serde(default)]
    maximized: bool,
    #[serde(default)]
    fullscreen: bool,
}

fn saved_exists_on_monitor(saved: &SavedWindowState, monitors: &[Rect]) -> bool {
    let (x, y) = if saved.maximized {
        (saved.prev_x, saved.prev_y)
    } else {
        (saved.x, saved.y)
    };
    let window = Rect {
        x,
        y,
        width: saved.width,
        height: saved.height,
    };
    monitors.iter().any(|monitor| monitor.intersects_window(window))
}

fn primary_bounds(saved: &SavedWindowState, primary: Rect) -> Option<(u32, u32, i32, i32)> {
    if saved.width == 0 || saved.height == 0 || primary.width == 0 || primary.height == 0 {
        return None;
    }
    let width = saved.width.min(primary.width);
    let height = saved.height.min(primary.height);
    let x = primary.x as i64 + (primary.width.saturating_sub(width) / 2) as i64;
    let y = primary.y as i64 + (primary.height.saturating_sub(height) / 2) as i64;
    Some((
        width,
        height,
        x.clamp(i32::MIN as i64, i32::MAX as i64) as i32,
        y.clamp(i32::MIN as i64, i32::MAX as i64) as i32,
    ))
}

fn read_saved_main_state<R: Runtime>(window: &WebviewWindow<R>) -> Option<SavedWindowState> {
    let path = window.path().app_config_dir().ok()?.join(WINDOW_STATE_FILENAME);
    let bytes = fs::read(path).ok()?;
    let states: HashMap<String, SavedWindowState> = serde_json::from_slice(&bytes).ok()?;
    states.get("main").cloned()
}

/// The window-state plugin restores a saved position only when its monitor is still attached.
/// When that monitor is gone, center the remembered size on the primary monitor instead of
/// leaving the window wherever the OS placed it.
pub fn apply_primary_fallback<R: Runtime>(window: &WebviewWindow<R>) -> tauri::Result<()> {
    let Some(saved) = read_saved_main_state(window) else {
        return Ok(());
    };
    if saved.width == 0 || saved.height == 0 {
        return Ok(());
    }
    let monitors: Vec<Rect> = window
        .available_monitors()?
        .into_iter()
        .map(|monitor| Rect::from_monitor((monitor.position().x, monitor.position().y), (monitor.size().width, monitor.size().height)))
        .collect();
    if monitors.is_empty() || saved_exists_on_monitor(&saved, &monitors) {
        return Ok(());
    }
    let Some(primary) = window.primary_monitor()? else {
        return Ok(());
    };
    let primary = Rect::from_monitor((primary.position().x, primary.position().y), (primary.size().width, primary.size().height));
    let Some((width, height, x, y)) = primary_bounds(&saved, primary) else {
        return Ok(());
    };
    // Restored maximized/fullscreen states are applied by the plugin before setup runs.
    // Return to a normal window so the move lands on the primary monitor, then reapply.
    if saved.maximized {
        let _ = window.unmaximize();
    }
    if saved.fullscreen {
        let _ = window.set_fullscreen(false);
    }
    window.set_size(PhysicalSize::new(width, height))?;
    window.set_position(PhysicalPosition::new(x, y))?;
    if saved.maximized {
        window.maximize()?;
    }
    if saved.fullscreen {
        window.set_fullscreen(true)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn saved(x: i32, y: i32, width: u32, height: u32) -> SavedWindowState {
        SavedWindowState {
            width,
            height,
            x,
            y,
            prev_x: x,
            prev_y: y,
            maximized: false,
            fullscreen: false,
        }
    }

    #[test]
    fn saved_position_on_an_existing_monitor_is_kept() {
        let monitors = vec![
            Rect::from_monitor((0, 0), (1920, 1080)),
            Rect::from_monitor((1920, 0), (2560, 1440)),
        ];
        let state = saved(2100, 100, 1440, 900);
        assert!(saved_exists_on_monitor(&state, &monitors));
    }

    #[test]
    fn removed_monitor_triggers_primary_fallback() {
        let monitors = vec![Rect::from_monitor((0, 0), (1920, 1080))];
        let state = saved(2500, 120, 1440, 900);
        assert!(!saved_exists_on_monitor(&state, &monitors));
        let bounds = primary_bounds(&state, monitors[0]).unwrap();
        assert_eq!(bounds, (1440, 900, 240, 90));
    }

    #[test]
    fn fallback_clamps_an_oversized_window_to_the_primary_monitor() {
        let monitors = vec![Rect::from_monitor((-1920, 0), (1920, 1080))];
        let state = saved(3000, 100, 3000, 2000);
        assert!(!saved_exists_on_monitor(&state, &monitors));
        let bounds = primary_bounds(&state, monitors[0]).unwrap();
        assert_eq!(bounds, (1920, 1080, -1920, 0));
    }

    #[test]
    fn maximized_window_checks_the_saved_restore_position() {
        let monitors = vec![Rect::from_monitor((0, 0), (1920, 1080))];
        let mut state = saved(100, 100, 1440, 900);
        state.maximized = true;
        state.x = 2500;
        state.y = 120;
        state.prev_x = 100;
        state.prev_y = 100;
        assert!(saved_exists_on_monitor(&state, &monitors));
    }

    #[test]
    fn empty_saved_geometry_has_no_fallback_bounds() {
        let primary = Rect::from_monitor((0, 0), (1920, 1080));
        assert!(primary_bounds(&saved(0, 0, 0, 0), primary).is_none());
    }
}
