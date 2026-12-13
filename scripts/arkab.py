"""Arknights AB 读取工具：给 UnityPy 注册 LZ4AK 解压（算法来自 Ark-Unpacker / MooncellWiki, BSD-3）"""
import os
import lz4.block
import UnityPy
from UnityPy.helpers import CompressionHelper
from UnityPy.enums.BundleFile import CompressionFlags

AB = os.environ.get("ARK_AB_RAW", r"D:\chengxuanzhuangmulu\Hypergryph Launcher\games\Arknights\Arknights_Data\StreamingAssets\AB\Windows")


def _extra(data, p, end):
    n = 0
    while p < end:
        b = data[p]; n += b; p += 1
        if b != 0xFF:
            break
    return n, p


def lz4ak(src, size):
    d = bytearray(src); ip = op = 0; n = len(d)
    while ip < n:
        lit = d[ip] & 0xF; mat = (d[ip] >> 4) & 0xF
        d[ip] = (lit << 4) | mat; ip += 1
        if lit == 0xF:
            l, ip = _extra(d, ip, n); lit += l
        ip += lit; op += lit
        if op >= size:
            break
        off = (d[ip] << 8) | d[ip + 1]
        d[ip] = off & 0xFF; d[ip + 1] = (off >> 8) & 0xFF; ip += 2
        if mat == 0xF:
            l, ip = _extra(d, ip, n); mat += l
        op += mat + 4
    return lz4.block.decompress(bytes(d), size)


CompressionHelper.DECOMPRESSION_MAP[CompressionFlags.LZHAM] = lz4ak


def load(*rel):
    return UnityPy.load(*[os.path.join(AB, r) for r in rel])
