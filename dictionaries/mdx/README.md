# 本地 MDX 词典目录 (`dictionaries/mdx/`)

将任意 `.mdx` 词典文件（以及可选的同名 `.css` 样式文件）放入此目录或其子文件夹中即可自动生效，**无需重启服务**：

```text
dictionaries/mdx/
├── WordNet-3.1/
│   ├── WordNet 3.1.mdx
│   └── wnsim.css
└── 你的其他词典/
    ├── xxx.mdx
    └── xxx.css
```

- 支持同时挂载多本 `.mdx` 词典，查词弹窗会自动展示切换标签。
- 支持 `@@@LINK=` 词形跳转重定向与同目录 `.css` 样式隔离渲染。
- 所有 `.mdx` 查词完全离线、0 Token 消耗，且跨 macOS / Windows / Linux 通用。
