# Image Enhancement Application

> A web-based platform for improving image quality using classical Image Processing and Artificial Intelligence techniques — featuring brightness/contrast/color tuning, denoising, sharpening, AI enhancement, upscaling, background removal, before/after comparison, batch processing, history tracking, and an admin dashboard.

[![Status](https://img.shields.io/badge/status-in%20development-blue.svg)](#roadmap)
[![Contributors](https://img.shields.io/badge/contributors-2-brightgreen.svg)](#contributors)
[![Platform](https://img.shields.io/badge/platform-Web%20(Desktop%20%7C%20Tablet%20%7C%20Mobile)-informational.svg)](#main-features)
[![Formats](https://img.shields.io/badge/formats-JPG%20%7C%20JPEG%20%7C%20PNG%20%7C%20WEBP-orange.svg)](#supported-formats)
[![License](https://img.shields.io/badge/license-MIT-green.svg)](#license)

---

## Table of Contents

- [Overview](#overview)
- [Main Features](#main-features)
- [Supported Formats](#supported-formats)
- [System Architecture](#system-architecture)
- [Processing Workflow](#processing-workflow)
- [Recommended Technology Stack](#recommended-technology-stack)
- [Planned Project Structure](#planned-project-structure)
- [Getting Started](#getting-started)
- [Environment Configuration](#environment-configuration)
- [Usage Guide](#usage-guide)
- [API Specification](#api-specification)
- [Admin Dashboard & Analytics](#admin-dashboard--analytics)
- [Security & Privacy](#security--privacy)
- [Performance & Reliability](#performance--reliability)
- [Roadmap](#roadmap)
- [Contributing](#contributing)
- [Contributors](#contributors)
- [License](#license)

---

## Overview

The **Image Enhancement Application** is a web-based platform that allows users to upload images and improve their quality using Image Processing and Artificial Intelligence techniques. It provides features such as brightness adjustment, contrast enhancement, noise removal, sharpening, background removal, and image upscaling. Users can preview enhanced images, compare them with original images, and download the final results.

> **Repository Status:** This repository currently contains the complete project specification and documentation. Implementation modules described in the architecture and setup sections outline the target design and development blueprint.

---

## Main Features

Below is the complete set of 20 core features supported by the platform design:

| # | Feature | Category | Description |
|:-:|:--------|:---------|:------------|
| 1 | **User Authentication** | Account & Security | Secure registration, login, and logout with hashed passwords and session/token-based authentication. |
| 2 | **User Profile Management** | Account & Security | Manage personal details, profile information, and account preferences. |
| 3 | **Image Upload** | Input & Preview | Upload images in **JPG**, **JPEG**, **PNG**, and **WEBP** formats with file validation and drag-and-drop support. |
| 4 | **Image Preview** | Input & Preview | Preview uploaded images instantly before applying any enhancements. |
| 5 | **Brightness Adjustment** | Core Adjustments | Increase or decrease image brightness with real-time visual feedback. |
| 6 | **Contrast Enhancement** | Core Adjustments | Improve image contrast, dynamic range, and overall visibility. |
| 7 | **Color Enhancement** | Core Adjustments | Adjust saturation, color temperature, and color balance accurately. |
| 8 | **Image Sharpening** | Core Adjustments | Improve image clarity, edge definition, and perceived sharpness. |
| 9 | **Noise Reduction** | Restoration | Remove unwanted digital noise and grain while preserving fine details. |
| 10 | **AI Image Enhancement** | AI Processing | Automatically improve overall image quality using deep learning models. |
| 11 | **Image Upscaling** | AI Processing | Increase image resolution (e.g., 2x / 4x) while preserving textures and visual fidelity. |
| 12 | **Background Removal** | AI Processing | Automatically detect foreground subjects and remove image backgrounds cleanly. |
| 13 | **Image Filters** | Creative & Editing | Apply curated visual effects and stylistic filters (e.g., grayscale, sepia, vivid, cool, warm). |
| 14 | **Crop and Rotate** | Creative & Editing | Crop to custom or preset aspect ratios, rotate images, and resize dimensions. |
| 15 | **Before and After Comparison** | Inspection | Interactively compare original and enhanced images side-by-side or with a split slider. |
| 16 | **Batch Image Processing** | Productivity | Upload, configure, and enhance multiple images together in a single workflow. |
| 17 | **Image Download** | Output & Export | Download enhanced images in selectable formats (**JPG**, **JPEG**, **PNG**, **WEBP**) and quality settings. |
| 18 | **Image History** | Storage & Tracking | View, manage, and re-download previously enhanced images from the user's history. |
| 19 | **Admin Dashboard** | Administration | Manage users, monitor image processing activities, and configure application settings. |
| 20 | **Responsive Design** | UX & Accessibility | Seamless adaptive layout supporting desktop, tablet, and mobile devices. |

---

### Feature Highlights

#### Authentication & Profile Management
- Account registration with email verification readiness and strong password policies.
- Protected routes ensuring users only access their own uploads, history, and settings.
- Editable profile details, display preferences, and secure logout across sessions.

#### Classical Image Processing & Editing
- Fine-grained sliders for **brightness**, **contrast**, **saturation**, **temperature**, and **color balance**.
- Edge-preserving **sharpening** (e.g., unsharp masking) and **noise reduction** (e.g., bilateral/non-local means filtering).
- Non-destructive **crop**, **rotate**, **resize**, and preset **visual filters** with reset/undo support.

#### AI-Powered Enhancements
- **One-Click AI Enhancement** for automatic exposure, tone, clarity, and color restoration.
- **Super-Resolution Upscaling** to boost resolution while minimizing blur and artifacts.
- **Automatic Background Removal** producing transparent PNG or clean solid-background outputs.

#### Comparison, Batch Workflow & Export
- Interactive **Before/After** comparison view to inspect improvements pixel-by-pixel.
- **Batch Processing** queue allowing consistent enhancement pipelines across multiple images simultaneously.
- Custom export controls for output format and compression quality, backed by persistent **Image History**.

---

## Supported Formats

| Format | Extension(s) | Upload Support | Download Support | Transparency |
|:-------|:------------:|:--------------:|:----------------:|:------------:|
| JPEG | `.jpg`, `.jpeg` | Yes | Yes | No |
| PNG | `.png` | Yes | Yes | Yes |
| WebP | `.webp` | Yes | Yes | Yes |

> **Note:** For images processed with **Background Removal**, downloading as **PNG** or **WEBP** is recommended to preserve alpha transparency.

---

## System Architecture

The platform follows a modular, layered web architecture that separates the responsive user interface, RESTful API layer, classical image processing engine, AI/ML inference workers, and persistent storage.

```mermaid
flowchart LR
    U["User / Admin (Desktop, Tablet, Mobile)"] --> FE["Web Frontend (Responsive UI)"]
    FE -->|"HTTPS / REST API"| API["Backend API Server (Auth, Profile, History, Admin)"]
    API --> DB[("Database (Users, Jobs, History, Settings)")]
    API --> STORE[("Object / File Storage (Original & Enhanced Images)")]
    API --> PROC["Image Processing Engine (Brightness, Contrast, Color, Filters, Crop/Rotate)"]
    API --> QUEUE["Background Job Queue (Batch & Heavy AI Tasks)"]
    QUEUE --> AI["AI / ML Inference Service (Auto-Enhance, Upscaling, BG Removal, Denoising)"]
    PROC --> STORE
    AI --> STORE
    AI --> DB
```

### Architectural Components

- **Frontend Client:** Responsive single-page application offering drag-and-drop uploads, real-time preview controls, interactive before/after sliders, batch queues, history gallery, and the admin dashboard.
- **Backend API Server:** Handles authentication, authorization (User vs. Admin roles), input validation, image metadata persistence, history queries, and job orchestration.
- **Classical Image Processing Engine:** Executes fast, deterministic adjustments (brightness, contrast, saturation, temperature, color balance, sharpening, denoising, crop, rotate, resize, and filters).
- **AI / ML Inference Service:** Runs deep learning pipelines for automatic image enhancement, super-resolution upscaling, and background segmentation/removal.
- **Storage & Database:** Persists user profiles, role permissions, processing logs, history metadata, and application configuration alongside original and enhanced image artifacts.

---

## Processing Workflow

```mermaid
flowchart TD
    A["Sign Up / Log In"] --> B["Upload Single or Multiple Images (JPG / JPEG / PNG / WEBP)"]
    B --> C["Validate Format, Dimensions & File Size"]
    C --> D["Preview Original Image"]
    D --> E{"Choose Enhancement Mode"}
    E -->|"Manual Controls"| F["Brightness, Contrast, Color, Sharpen, Denoise, Filters, Crop & Rotate"]
    E -->|"AI Tools"| G["AI Enhance / Upscale / Background Removal"]
    F --> H["Generate Enhanced Output"]
    G --> H
    H --> I["Before & After Comparison View"]
    I -->|"Adjust Again"| E
    I -->|"Satisfied"| J["Save to Image History"]
    J --> K["Select Format & Quality Settings"]
    K --> L["Download Enhanced Image(s)"]
```

### Recommended Processing Order

When chaining multiple adjustments together in a single pipeline, applying operations in this order helps preserve visual quality:

1. **Crop, Rotate & Resize** — Establish target framing and geometry.
2. **Noise Reduction** — Clean grain and compression artifacts before boosting detail.
3. **Background Removal** *(optional)* — Isolate foreground subject cleanly.
4. **AI Enhancement / Upscaling** — Reconstruct global tone and higher resolution.
5. **Brightness, Contrast & Color Balance** — Fine-tune exposure, saturation, and temperature.
6. **Image Filters** — Apply optional stylistic color grading.
7. **Image Sharpening** — Apply crisp final edge definition before encoding.

---

## Recommended Technology Stack

Since this repository defines the platform blueprint, the stack below represents the recommended implementation technologies for each layer:

| Layer | Recommended Options | Purpose |
|:------|:--------------------|:--------|
| **Frontend** | React / Next.js + TypeScript, Tailwind CSS | Responsive web UI, editor controls, comparison slider, admin dashboard |
| **Backend API** | FastAPI (Python) or Flask / Django REST | REST endpoints, authentication, validation, orchestration |
| **Image Processing** | OpenCV, Pillow (PIL), NumPy, scikit-image | Brightness, contrast, color balance, sharpening, denoising, crop/rotate, filters |
| **AI / ML Models** | PyTorch / ONNX Runtime, Real-ESRGAN (upscaling), rembg / U²-Net (background removal), Zero-DCE / Restormer (enhancement & denoising) | Automated quality improvement, super-resolution, foreground segmentation |
| **Task Queue** | Celery + Redis | Asynchronous batch processing and GPU/CPU-intensive AI jobs |
| **Database** | PostgreSQL or SQLite (development) | Users, roles, image history records, job logs, app settings |
| **Authentication** | JWT (access/refresh tokens) + bcrypt/Argon2 | Secure registration, login, logout, and RBAC |
| **Storage** | Local filesystem (dev) / S3-compatible object storage (prod) | Original and enhanced image files |
| **Deployment** | Docker & Docker Compose, Nginx | Reproducible environments, reverse proxy, TLS termination |

---

## Planned Project Structure

```text
Ml-Image-enhancement/
├── backend/
│   ├── app/
│   │   ├── api/                 # Route handlers (auth, users, images, batch, history, admin)
│   │   ├── core/                # Config, security, JWT helpers, logging
│   │   ├── models/              # Database models (User, ImageRecord, BatchJob, AppSetting)
│   │   ├── schemas/             # Request/response validation schemas
│   │   ├── services/
│   │   │   ├── image_ops.py     # Brightness, contrast, color, sharpen, denoise, filters, crop/rotate
│   │   │   ├── ai_enhance.py    # AI enhancement, upscaling, background removal pipelines
│   │   │   ├── batch.py         # Multi-image batch processing orchestration
│   │   │   └── storage.py       # Image upload, retrieval, cleanup, and export
│   │   ├── workers/             # Async background task definitions
│   │   └── main.py              # API application entry point
│   ├── tests/                   # Unit and integration tests
│   └── requirements.txt         # Python dependencies
├── frontend/
│   ├── src/
│   │   ├── components/          # Reusable UI (Uploader, CompareSlider, Controls, Navbar)
│   │   ├── pages/               # Auth, Profile, Editor, Batch, History, Admin Dashboard
│   │   ├── services/            # API client helpers
│   │   ├── hooks/               # Custom state and upload hooks
│   │   └── styles/              # Responsive styling and themes
│   ├── package.json
│   └── tsconfig.json
├── docs/                        # Additional architecture notes and screenshots
├── docker-compose.yml           # Local multi-service setup blueprint
├── .env.example                 # Environment variable template
├── .gitignore
└── README.md
```
