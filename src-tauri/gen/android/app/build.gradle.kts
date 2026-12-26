import java.util.Properties
import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("rust")
}

val tauriProperties = Properties().apply {
    val propFile = file("tauri.properties")
    if (propFile.exists()) {
        propFile.inputStream().use { load(it) }
    }
}

android {
    compileSdk { version = release(37) { minorApiLevel = 2 } }
    buildToolsVersion = "37.0.0"
    ndkVersion = "30.0.16248370"
    externalNativeBuild { cmake { path = file("src/main/cpp/CMakeLists.txt"); version = "4.4.5" } }
    sourceSets["main"].assets.srcDir(layout.buildDirectory.dir("timbre").get().asFile)
    sourceSets["main"].assets.srcDir("../../../../vendor")
    sourceSets["main"].assets.srcDir("../../../weights/neri")
    androidResources { noCompress += "bin" }
    namespace = "com.ggobp.stvorhy"
    packaging { jniLibs.useLegacyPackaging = true }
    defaultConfig {
        externalNativeBuild { cmake { arguments += "-DANDROID_STL=c++_shared" } }
        manifestPlaceholders["usesCleartextTraffic"] = "false"
        applicationId = "com.ggobp.stvorhy"
        minSdk = 24
        targetSdk = 37
        versionCode = tauriProperties.getProperty("tauri.android.versionCode", "1").toInt()
        versionName = tauriProperties.getProperty("tauri.android.versionName", "1.0")
    }
    buildTypes {
        getByName("debug") {
            manifestPlaceholders["usesCleartextTraffic"] = "true"
            isDebuggable = true
            isJniDebuggable = true
            isMinifyEnabled = false
            packaging {
                jniLibs.keepDebugSymbols.add("*/arm64-v8a/*.so")
                jniLibs.keepDebugSymbols.add("*/armeabi-v7a/*.so")
                jniLibs.keepDebugSymbols.add("*/x86/*.so")
                jniLibs.keepDebugSymbols.add("*/x86_64/*.so")
            }
        }
        getByName("release") {
            optimization {
               enable = true
            }
            proguardFiles(
                *fileTree(".") {
                  include("**/*.pro")
                  exclude("build/**")
                }.files.toTypedArray()
            )
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    buildFeatures {
        buildConfig = true
        prefab = true
    }
}

kotlin {
    compilerOptions {
        jvmTarget = JvmTarget.JVM_17
    }
}

rust {
    rootDirRel = "../../../"
}

dependencies {
    // Align transitive runtimes used by Tauri and the media importer.
    // Constraints do not add an artifact when its last consumer goes away.
    implementation(platform("org.jetbrains.kotlin:kotlin-bom:2.5.0"))
    implementation(platform("org.jetbrains.kotlinx:kotlinx-coroutines-bom:1.11.0"))
    implementation(platform("org.jetbrains.kotlinx:kotlinx-serialization-bom:1.13.0"))
    implementation(platform("com.fasterxml.jackson:jackson-bom:2.23.1"))
    constraints {
        implementation("androidx.core:core-ktx:1.20.0")
        implementation("androidx.compose.runtime:runtime-annotation:1.13.1")
        implementation("androidx.customview:customview-poolingcontainer:1.1.0")
        implementation("androidx.navigationevent:navigationevent:1.2.0")
        implementation("commons-codec:commons-codec:1.23.0")
        implementation("org.apache.commons:commons-lang3:3.22.0")
        implementation("androidx.core:core:1.20.0")
        implementation("androidx.annotation:annotation:1.11.0")
        implementation("androidx.annotation:annotation-experimental:1.6.0")
        implementation("androidx.collection:collection:1.7.0")
        implementation("androidx.concurrent:concurrent-futures:1.3.0")
        implementation("androidx.profileinstaller:profileinstaller:1.4.1")
        implementation("androidx.startup:startup-runtime:1.2.0")
        implementation("androidx.tracing:tracing:2.0.5")
        implementation("androidx.versionedparcelable:versionedparcelable:1.2.1")
        implementation("androidx.savedstate:savedstate:1.5.0")
        implementation("androidx.vectordrawable:vectordrawable:1.2.0")
        implementation("androidx.vectordrawable:vectordrawable-animated:1.2.0")
        implementation("androidx.drawerlayout:drawerlayout:1.2.0")
        implementation("androidx.emoji2:emoji2:1.7.0")
        implementation("androidx.emoji2:emoji2-views-helper:1.7.0")
        implementation("androidx.fragment:fragment:1.9.2")
        implementation("androidx.loader:loader:1.2.0")
        implementation("androidx.viewpager:viewpager:1.1.0")
        implementation("androidx.viewpager2:viewpager2:1.1.0")
        implementation("androidx.coordinatorlayout:coordinatorlayout:1.4.0")
        implementation("androidx.constraintlayout:constraintlayout:2.2.2")
        implementation("androidx.constraintlayout:constraintlayout-core:1.1.2")
        implementation("androidx.recyclerview:recyclerview:1.4.0")
        implementation("androidx.transition:transition:1.7.2")
        implementation("androidx.graphics:graphics-shapes:1.1.0")
        implementation("commons-io:commons-io:2.22.0")
        implementation("org.apache.commons:commons-compress:1.28.0")
        implementation("org.jetbrains:annotations:26.1.0")
        implementation("org.jspecify:jspecify:1.0.1")
        implementation("com.google.errorprone:error_prone_annotations:2.54.0")
    }
    implementation("com.google.oboe:oboe:1.11.2")
    implementation("com.microsoft.onnxruntime:onnxruntime-android:1.32.0")
    implementation("io.github.junkfood02.youtubedl-android:library:0.18.1")
    implementation("androidx.webkit:webkit:1.18.0")
    implementation("androidx.appcompat:appcompat:1.8.0")
    implementation("androidx.activity:activity:1.13.1")
    implementation("com.google.android.material:material:1.14.0")
    implementation("androidx.lifecycle:lifecycle-process:2.11.1")
    testImplementation("junit:junit:4.13.2")
    androidTestImplementation("androidx.test.ext:junit:1.3.0")
    androidTestImplementation("androidx.test.espresso:espresso-core:3.7.0")
}

apply(from = file("tauri.build.gradle.kts"))

val copyTimbre = tasks.register<Copy>("copyTimbre") {
    from("../../../../public/models/timbre.onnx")
    into(layout.buildDirectory.dir("timbre"))
}
tasks.named("preBuild").configure { dependsOn(copyTimbre) }
