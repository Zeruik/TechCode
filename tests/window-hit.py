import ctypes as c,sys
from ctypes import wintypes as W
u=c.windll.user32
u.SetThreadDpiAwarenessContext(c.c_void_p(-4))
x,y,expected=map(int,sys.argv[1:4])
u.WindowFromPoint.argtypes=[W.POINT];u.WindowFromPoint.restype=W.HWND
h=u.WindowFromPoint(W.POINT(x,y))
if u.GetAncestor(h,2)!=expected:sys.exit("test window is not foreground at requested point")
hit=u.SendMessageW(expected,0x84,0,(x&65535)|((y&65535)<<16))
print("native hit",hit,flush=True)
u.SetCursorPos(x,y);u.mouse_event(2,0,0,0,0);u.mouse_event(4,0,0,0,0)
