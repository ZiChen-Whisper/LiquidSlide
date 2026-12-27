Attribute VB_Name = "RibbonCommands"
Option Explicit

' The matching Office runtime claims the click. For unsaved decks the tag
' disambiguates documents even when Office supplies no file URL.
Public Sub LSStudioCommand(control As Office.IRibbonControl)
    LSQueueStudioCommand control.Tag
End Sub

Public Function LSWindowKey(ByVal w As DocumentWindow) As String
    Dim raw As String, i As Long, key As String
    raw = w.Presentation.FullName & Chr$(30) & w.Caption
    For i = 1 To Len(raw)
        key = key & Right$("0000" & Hex$(AscW(Mid$(raw, i, 1))), 4)
    Next i
    LSWindowKey = key
End Function

Public Sub LSOpenDocument(ByVal key As String)
    Dim w As DocumentWindow, match As DocumentWindow
    For Each w In Application.Windows
        If StrComp(LSWindowKey(w), key, vbTextCompare) = 0 Then
            If Not match Is Nothing Then Err.Raise 5
            Set match = w
        End If
    Next w
    If match Is Nothing Then Err.Raise 5
    match.Activate
    LSQueueStudioCommand "open"
End Sub

Private Sub LSQueueStudioCommand(ByVal action As String)
    Dim deck As Presentation, target As Shape, sel As Selection
    Dim filename As String, token As String, slideId As String, shapeId As String
    Dim f As Integer, folder As String, i As Long, encoded As String
    On Error GoTo failed
    Set deck = ActivePresentation
    Select Case action
        Case "clear", "white", "black", "frost", "shadow", "outline"
            Set sel = ActiveWindow.Selection
            If Not LSOneShape(sel) Then Exit Sub
            Set target = sel.ShapeRange(1)
            slideId = CStr(ActiveWindow.View.Slide.SlideID)
            shapeId = CStr(target.Id)
        Case "open", "preferences", "about", "pins"
        Case Else
            Exit Sub
    End Select
    Randomize
    token = Hex$(CLng(Timer * 100)) & "-" & Hex$(CLng(Rnd * 16777215))
    If Len(deck.Path) > 0 Then
        filename = deck.FullName
        For i = 1 To Len(filename)
            encoded = encoded & Right$("0000" & Hex$(AscW(Mid$(filename, i, 1))), 4)
        Next i
    Else
        deck.Tags.Add "LIQUIDSLIDE_RIBBON", token
    End If
    folder = Environ$("HOME") & "/Documents/LiquidSlideNative/"
    f = FreeFile
    Open folder & "studio-" & token & ".tmp" For Output As #f
    Print #f, action & "|" & token & "|" & encoded & "|" & slideId & "|" & shapeId & "|" & LSWindowKey(ActiveWindow)
    Close #f
    f = 0
    Name folder & "studio-" & token & ".tmp" As folder & "studio-" & token & ".ready"
    Exit Sub
failed:
    On Error Resume Next
    If f <> 0 Then Close #f
    MsgBox "LiquidSlide could not send this command to the current presentation.", vbInformation
End Sub
