const HtmlWebpackPlugin = require("html-webpack-plugin");
const CopyWebpackPlugin = require("copy-webpack-plugin");
const path = require("path");

module.exports = async (_env, argv) => {
  const isDev = argv.mode !== "production";
  const mac = Boolean(_env?.mac);
  return {
    devtool: isDev ? "source-map" : false,
    entry: mac ? "./src/mac/entry.ts" : "./src/index.tsx",
    output: {
      clean: true,
      filename: isDev ? "taskpane.js" : "taskpane.[contenthash:12].js",
      path: path.resolve(__dirname, mac ? "dist-mac" : "dist")
    },
    resolve: { extensions: [".ts", ".tsx", ".js"], alias: { "@liquid-dom/core$": path.resolve(__dirname, "vendor/liquid-dom/index.js") } },
    module: {
      rules: [
        { test: /\.tsx?$/, exclude: /node_modules/, use: { loader: "ts-loader", options: { transpileOnly: true } } },
        { test: /preview-background\.(png|webp)$/, type: "asset/resource", generator: { filename: "assets/[name][ext]" } },
        { test: /\.css$/, use: ["style-loader", "css-loader"] }
      ]
    },
    plugins: [
      new HtmlWebpackPlugin({ template: mac ? "./macos/mac.html" : "./src/taskpane.html", filename: mac ? "mac.html" : "taskpane.html" }),
      ...(mac ? [
        new HtmlWebpackPlugin({ template: "./macos/mac.html", filename: "mac-commands.html" }),
        new HtmlWebpackPlugin({ template: "./macos/mac.html", filename: "mac-dialog.html" }),
        new HtmlWebpackPlugin({ template: "./macos/companion.html", filename: "companion.html" }),
        new (require("webpack").NormalModuleReplacementPlugin)(/preview-background\.png$/, path.resolve(__dirname, "macos/preview-background.webp")),
        new CopyWebpackPlugin({ patterns: [{ from: "macos/icons", to: "icons" }] })
      ] : []),
      new CopyWebpackPlugin({ patterns: [{ from: "assets", to: "assets", globOptions: { ignore: mac ? ["**/preview-background.png", "**/preview-fallback.svg", "**/*.jpg", "**/LiquidSlide/**", "**/readme/**", "**/演示效果.png", "**/关于.png", "**/打开面板.png"] : ["**/preview-background.jpg"] } }] })
    ],
    devServer: {
      hot: true,
      headers: { "Access-Control-Allow-Origin": "*" },
      port: 3000,
      static: { directory: path.join(__dirname, "assets"), publicPath: "/assets" }
    }
  };
};
