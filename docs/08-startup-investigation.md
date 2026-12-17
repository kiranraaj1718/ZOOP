# 08 AI service start-up investigation

**State: unresolved.** The symptom has not come back since the fix, but its root cause was never found. The investigation stays open: if the service ever closes at start again, note the time and the exit code from `npm start`, and continue here.

**Symptom (Phase 1):** in a clean copy of the project, the Python service sometimes closed two to three seconds after starting, with no error message.

| Evidence | Finding |
|---|---|
| Exit code `0xC000013A` | Windows' code for "console closed or Ctrl+C". Not a Python error |
| Process list | The `python.exe` in a virtual environment only launches the real one |
| 12 starts through the launcher, in the copy | 6 closed |
| 12 starts of the real Python, without a console | 0 closed |
| 20 further start and stop cycles on 17 December | 0 failures |

**Fix:** the start script runs the real Python directly. A failed start now also reports its exit code.

**Not known:** which program or event closed the console. The cause was not proven.
