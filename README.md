# 一个小插件，缓解你的笔记库存储焦虑

## 楔子

思源笔记库越来越大了，在手机上占的存储量已经远远超过了排名第二位的微信。我也没在笔记里塞什么视频，主要是剪藏了太多公众号、头条号文章惹的祸。现在很多技术类文章都喜欢用 AI 生成的配图，尤其是 NanoBanana 画信息图、流程图效果很赞，有些作者就把生成的原图贴到文章里，每个图片都可能有几兆大小，剪藏下来的笔记文档也就很大了。

![image](https://raw.githubusercontent.com/famotime/siyuan-image-quickedit/main/assets/image-20260328212744-2amfjqc.png)

## 图片快剪，缓解你的存储焦虑

但实际上笔记中的很多图片并不需要保存高分辨率的原图，只需要看得清就行了。所以我就针对如何快速压缩图片开发了一个小插件，为思源笔记中的图片提供快速转换、压缩和批量处理能力。

- 在图片点击右键，通过通知和菜单项，快速查看图片信息（分辨率、大小、色深）及当前文档内嵌资源总大小。
- 支持单图快捷操作：`转为 WebP`​、`压缩到 75%`、`压缩到 50%`​、`压缩到 30%`​、`压缩到 10%` 与 `添加图像边框`。
- 提供三种压缩策略可选：`综合比较`（推荐）、`优先压缩分辨率`、`优先压缩颜色`，按需平衡体积与画质。
- 默认原图不会删除，处理结果会插入到原图下方，供人工比对后处理。
- 支持超级块多图横向合并：可自定义图片间距、边框宽度与颜色、统一裁剪最小高度，并可选“合并后备份原超级块到子文档”。
- 支持文档级批量操作：提供“新增结果”与“替换原图”双模式一键处理当前文档全部图片，支持配置小体积/小尺寸图片自动跳过阈值。
- 插件设置中可分别控制图片右键菜单和文档批量菜单中显示哪些命令，并支持与 PowerButtons 等外部插件集成调用。
- 更复杂的图片编辑需求，可以配置后使用本机图片编辑软件打开（Electron 桌面端），保存后自动刷新笔记内容。

---

![image](https://raw.githubusercontent.com/famotime/siyuan-image-quickedit/main/assets/image-20260328211324-8bshq1r.png)

![image](https://raw.githubusercontent.com/famotime/siyuan-image-quickedit/main/assets/image-20260328211814-83lo9he.png)

![image](https://raw.githubusercontent.com/famotime/siyuan-image-quickedit/main/assets/image-20260328211631-894yjrs.png)

![image](https://raw.githubusercontent.com/famotime/siyuan-image-quickedit/main/assets/image-20260328211922-03ihi5z.png)

---

插件使用问题可以在这个帖子反馈：[一个小插件，缓解你的笔记存储焦虑 - 链滴](https://ld246.com/article/1774704617700)