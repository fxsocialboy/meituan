#!/usr/bin/env bash

# ==========================================
# API-Mind 安装脚本
# 下载最新版本的 api-mind 并安装到 ~/.local/bin/
# ==========================================

set -e

TOOL_NAME="api-mind"
# 下载链接已经是指向具体的文件名 'api-mind'
DOWNLOAD_URL="https://cdn-tos-cn.bytedance.net/obj/regression-case-prioritization-cn/api-mind/api-mind"
INSTALL_DIR="${HOME}/.local/bin"

# ==========================================
# 工具函数
# ==========================================

# 检查是否为支持的平台
check_platform() {
    local os_type arch
    os_type="$(uname -s)"
    arch="$(uname -m)"

    if [[ "$os_type" != "Darwin" ]]; then
        echo "[Error] This tool currently only supports macOS (Darwin)." >&2
        echo "Your OS: $os_type" >&2
        exit 1
    fi

    # 如果是 arm64，给出 Rosetta 提示
    if [[ "$arch" == "arm64" ]]; then
        echo "⚠️  Detected Apple Silicon (arm64)." >&2
        echo "   Note: The binary is x86_64 and will run via Rosetta 2." >&2
    fi
}

# ==========================================
# 主逻辑
# ==========================================

main() {
    # 检查平台兼容性
    check_platform

    # 创建安装目录
    mkdir -p "$INSTALL_DIR"

    local dest_path="${INSTALL_DIR}/${TOOL_NAME}"
    local tmp_path="${dest_path}.tmp.$$"

    # 清理可能存在的旧临时文件
    rm -f "$tmp_path" 2>/dev/null

    echo "正在下载 ${TOOL_NAME}..."

    # 添加时间戳参数以绕过 CDN 缓存
    local cache_buster="?v=$(date +%s)"
    local final_url="${DOWNLOAD_URL}${cache_buster}"
    
    echo "Downloading from: ${final_url}"

    if command -v curl &>/dev/null; then
        curl -fsSL --connect-timeout 10 --max-time 300 -o "$tmp_path" "${final_url}"
    elif command -v wget &>/dev/null; then
        wget -q --timeout=300 -O "$tmp_path" "${final_url}"
    else
        echo "[Error] Neither curl nor wget is available." >&2
        exit 1
    fi

    # 检查下载的文件是否有效
    if [[ ! -s "$tmp_path" ]]; then
        echo "[Error] Downloaded file is empty" >&2
        rm -f "$tmp_path" 2>/dev/null
        exit 1
    fi

    # 设置执行权限并安装
    chmod 755 "$tmp_path"
    mv -f "$tmp_path" "$dest_path"

    echo "✅ ${TOOL_NAME} 已安装到 ${dest_path}"

    # 检查安装目录是否在 PATH 中
    if ! echo "$PATH" | tr ':' '\n' | grep -qx "$INSTALL_DIR"; then
        echo ""
        echo "⚠️  ${INSTALL_DIR} 不在 PATH 中，请将以下内容添加到 shell 配置文件（~/.bashrc 或 ~/.zshrc）："
        echo ""
        echo "  export PATH=\"\$HOME/.local/bin:\$PATH\""
        echo ""
        echo "然后执行: source ~/.bashrc  (或 source ~/.zshrc)"
    fi

    echo ""
    echo "安装完成。运行 '${TOOL_NAME} --version' 查看版本信息。"
}

main "$@"
