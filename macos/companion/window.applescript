on keyFor(w)
    tell application id "com.microsoft.PowerPoint"
        return (full name of presentation of w as text) & (ASCII character 30) & (caption of w as text)
    end tell
end keyFor

on run argv
    if application id "com.microsoft.PowerPoint" is not running then return "EMPTY"
    with timeout of 4 seconds
        tell application id "com.microsoft.PowerPoint"
            if item 1 of argv is "snapshot" then
                if (count of slide show windows) > 0 then return "SHOW"
                if (count of document windows) = 0 then return "EMPTY"
                set snapshotRows to {}
                set d to ASCII character 31
                repeat with i from 1 to count of document windows
                    set candidate to document window i
                    set b to bounds of candidate
                    set end of snapshotRows to ((item 1 of b as text) & d & (item 2 of b as text) & d & (item 3 of b as text) & d & (item 4 of b as text) & d & my keyFor(candidate))
                end repeat
                set AppleScript's text item delimiters to ASCII character 29
                return snapshotRows as text
            end if
            if item 1 of argv is "list" then
                set windowKeyList to {}
                repeat with i from 1 to count of document windows
                    set candidate to document window i
                    set end of windowKeyList to my keyFor(candidate)
                end repeat
                set AppleScript's text item delimiters to ASCII character 29
                return windowKeyList as text
            end if
            if item 1 of argv is "switch" then
                -- In the background, DocumentWindow.Activate can leave VBA's
                -- ActivePresentation pointing at the previous window.
                activate
                run VB macro macro name "LiquidSlideNative.ppam!LSOpenDocument" list of parameters {item 2 of argv}
                return my keyFor(active window)
            end if
            if item 1 of argv is not "resize" and (count of slide show windows) > 0 then return "SHOW"
            if (count of document windows) = 0 then return "EMPTY"
            if item 1 of argv is "read" then
                set w to active window
                if class of w is not document window then return "EMPTY"
            else
                set matches to {}
                repeat with i from 1 to count of document windows
                    set candidate to document window i
                    if my keyFor(candidate) = item 2 of argv then set end of matches to candidate
                end repeat
                if (count of matches) is not 1 then return "MISSING"
                set w to item 1 of matches
                if item 1 of argv is "resize" then
                    set oldFrame to bounds of w
                    repeat with i from 1 to 4
                        if (item i of oldFrame) is not ((item (2 + i) of argv) as integer) then return "MOVED"
                    end repeat
                    set bounds of w to {item 7 of argv as integer, item 8 of argv as integer, item 9 of argv as integer, item 10 of argv as integer}
                end if
            end if
            set b to bounds of w
            set d to ASCII character 31
            return (item 1 of b as text) & d & (item 2 of b as text) & d & (item 3 of b as text) & d & (item 4 of b as text) & d & my keyFor(w)
        end tell
    end timeout
end run
