plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "io.basdhaweio.forge"
    compileSdk = 35

    defaultConfig {
        applicationId = "io.basdhaweio.forge"
        minSdk = 26
        targetSdk = 35
        // CI bumps the version on every build so new APKs install over old ones.
        versionCode = System.getenv("GITHUB_RUN_NUMBER")?.toIntOrNull() ?: 1
        versionName = "1.0"
    }

    // Committed keystore (the standard well-known debug credentials, same file as the Library app) keeps the
    // signature stable across CI runs, so an update installs over the previous build without an uninstall.
    signingConfigs {
        getByName("debug") {
            storeFile = file("debug.keystore")
            storePassword = "android"
            keyAlias = "androiddebugkey"
            keyPassword = "android"
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.activity:activity-ktx:1.9.3")
    // Health Connect: sleep and workouts a ring or watch has written on this phone (Health.kt)
    // 1.1.0-beta01 is the newest that builds with compileSdk 35 and this Gradle plugin; 1.1.0 stable needs
    // compileSdk 36 and Android Gradle plugin 8.9.1.
    implementation("androidx.health.connect:connect-client:1.1.0-beta01")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.7.3")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.7")
}
