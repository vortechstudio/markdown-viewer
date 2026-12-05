use std::path::PathBuf;
use std::sync::Mutex;

pub struct Workspace {
    pub root: Mutex<Option<PathBuf>>,
}

impl Workspace {
    pub fn new() -> Self {
        Self {
            root: Mutex::new(None),
        }
    }
}
