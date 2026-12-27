on run argv
    set operation to item 1 of argv
    set addinPath to item 2 of argv
    tell application id "com.microsoft.Powerpoint"
        set companion to missing value
        if exists add in "LiquidSlideNative" then
            set existing to add in "LiquidSlideNative"
            if (full name of existing) is not addinPath then error "检测到另一路径的同名加载项，请检查其来源。"
            set companion to existing
        end if
        if operation is "remove" then
            if companion is not missing value then
                set auto load of companion to false
                set loaded of companion to false
            end if
        else if operation is "enable" then
            if companion is missing value then
                open (POSIX file addinPath)
                set companion to add in "LiquidSlideNative"
            else if not (loaded of companion) then
                set loaded of companion to true
            end if
            if not (loaded of companion) then error "请在 PowerPoint 中为 LiquidSlideNative.ppam 启用宏。"
            set auto load of companion to true
        end if
    end tell
end run
