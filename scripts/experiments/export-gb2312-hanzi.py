"""冻结 GB2312 汉字区位，不使用 WHATWG 的 GBK 兼容解码别名。"""
import sys
from pathlib import Path

rows = [
    (bytes([a, b]).decode("gb2312", errors="strict"), f"{a - 160:02}{b - 160:02}", 1 if a <= 0xD7 else 2)
    for a in range(0xB0, 0xF8)
    for b in range(0xA1, 0xFF)
    if not (a == 0xD7 and b > 0xF9)
]
assert len(rows) == len({row[0] for row in rows}) == 6763
assert sum(row[2] == 1 for row in rows) == 3755
content = (
    "# GB/T 2312-1980 Hanzi; Python strict gb2312 codec; 16-87 zones, excluding 55-90..94\n"
    "# character\tzone-position\tlevel\n"
    + "".join(f"{char}\t{position}\t{level}\n" for char, position, level in rows)
)
path = Path(__file__).resolve().parents[1] / "data" / "gb2312-hanzi.tsv"
if "--check" in sys.argv:
    assert path.read_text(encoding="utf-8") == content
else:
    path.write_text(content, encoding="utf-8")
print(f"GB2312: {len(rows)} Hanzi; {path}")
