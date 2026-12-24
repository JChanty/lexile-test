# Lexile Lab · 蓝思值自测网页

基于 **Next.js (App Router)** + 原生 **HTML / JavaScript / CSS** 构建的纯前端蓝思值（Lexile）自测与文本难度估算网页，已配置 `output: 'export'` 静态导出，方便后续直接托管到 GitHub Pages。

## 功能

- **二分自适应阅读测定**：176 道原创分级短文（`150L–1455L`，每 `15L` 一档各 2 道平行题，重测优先避开近期已做题）；答对加难度、答错减难度，方向反转时步长折半（初始 `±280L`，最小 `±30L`），连续 10 题难度维持在 `≤180L` 区间内即正式测定（满 12 题可提前结算，上限 30 题）。
- **可视化收敛轨迹与报告**：实时绘制难度收敛折线图、稳定区间色带与 10 格稳定度条；结果页展示置信区间、分级刻度尺、美国年级 / CEFR / 国内阶段对照、推荐书单、逐题难度变化复盘与 `localStorage` 历史记录。
- **文本难度估算**：粘贴英文段落即可计算词数、句长、平均音节与参考蓝思值区间。

> 说明：蓝思值（Lexile Measure）为 MetaMetrics 专有标准，本工具结果仅为基于阶梯阅读与文本特征的参考估算，并非官方认证成绩。

## 本地运行

```bash
npm install
npm run dev      # 开发预览：http://localhost:3000
npm test         # 运行核心算法与题库单元测试
npm run build    # 生成静态站点到 ./out
```

## 托管到 GitHub Pages

项目已内置 [deploy.yml](.github/workflows/deploy.yml)，推送到 `main` 分支后会自动运行单元测试、按仓库名设置 `NEXT_PUBLIC_BASE_PATH`（`<用户名>.github.io` 主站仓库自动留空，项目仓库自动设为 `/<仓库名>`），并发布 `out/` 到 GitHub Pages。

1. 在 GitHub 新建公开仓库（例如 `lexile-test`），并在仓库 **Settings → Pages → Build and deployment → Source** 选择 **GitHub Actions**。
2. 关联远端并推送：
   ```bash
   git remote add origin https://github.com/<你的用户名>/lexile-test.git
   git push -u origin main
   ```
