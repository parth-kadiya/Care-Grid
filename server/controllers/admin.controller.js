const bcrypt = require('bcryptjs');
const Admin = require('../models/Admin');
const Doctor = require('../models/Doctor');
const Appointment = require('../models/Appointment');
const ChatConversation = require('../models/ChatConversation');
const OtpChallenge = require('../models/OtpChallenge');
const { uploadToCloudinary, deleteFromCloudinary } = require('../services/cloudinary');
const { issueChallenge } = require('../services/otpService');

exports.loginAdmin = async (req, res, next) => {
  try {
    const { email, password } = req.body;

    const admin = await Admin.findOne({ email });
    if (!admin) {
      return res.status(401).json({ success: false, message: "Invalid admin credentials" });
    }

    const isMatch = await bcrypt.compare(password, admin.password);
    if (!isMatch) {
      return res.status(401).json({ success: false, message: "Invalid admin credentials" });
    }

    const challenge = await issueChallenge({
      accountType: 'superadmin',
      purpose: 'login',
      accountId: admin._id,
      email: admin.email
    });
    res.json({ success: true, requiresOtp: true, message: 'Verification code sent to your registered email', ...challenge });

  } catch (error) {
    next(error);
  }
};

exports.getAllDoctors = async (req, res, next) => {
  try {
    const doctors = await Doctor.find().select('-password').sort({ _id: -1 });
    res.json({ success: true, data: doctors });
  } catch (error) {
    next(error);
  }
};

exports.deleteDoctor = async (req, res, next) => {
  try {
    const doctor = await Doctor.findById(req.params.id);
    
    if (!doctor) {
      return res.status(404).json({ success: false, message: "Doctor not found" });
    }

    const photoUrl = doctor.photoUrl;
    const sliderImages = [...(doctor.sliderImages || [])];
    await doctor.deleteOne();
    await Appointment.deleteMany({ doctor: doctor._id });
    await ChatConversation.deleteMany({ ownerType: 'doctor', owner: doctor._id });
    await OtpChallenge.deleteMany({ accountType: 'doctor', accountId: doctor._id });
    if (photoUrl) await deleteFromCloudinary(photoUrl);
    await Promise.all(sliderImages.map(url => deleteFromCloudinary(url)));
    res.json({ success: true, message: "Doctor completely removed" });

  } catch (error) {
    next(error);
  }
};

exports.updateDoctorAsAdmin = async (req, res, next) => {
  try {
    const doctor = await Doctor.findById(req.params.id);

    if (!doctor) {
      return res.status(404).json({ success: false, message: "Doctor not found" });
    }

    let replacedPhotoUrl = '';
    let replacedSliderImages = [];
    if (req.files && req.files.profilePhoto) {
      replacedPhotoUrl = doctor.photoUrl;
      doctor.photoUrl = await uploadToCloudinary(req.files.profilePhoto[0].buffer, 'image');
    }

    if (req.files && req.files.sliderImages) {
      replacedSliderImages = [...(doctor.sliderImages || [])];
      const uploadPromises = req.files.sliderImages.map(file => uploadToCloudinary(file.buffer, 'image'));
      doctor.sliderImages = await Promise.all(uploadPromises);
    }

    if (!doctor.personalDetails) doctor.personalDetails = {};
    if (!doctor.aiContent) doctor.aiContent = {};

    doctor.name = req.body.name || doctor.name;
    doctor.theme = req.body.theme || doctor.theme;

    const personalFields = ['education', 'speciality', 'clinicName', 'location', 'phone', 'email', 'workDays', 'visitingHours'];
    personalFields.forEach(field => {
      if (req.body[field]) doctor.personalDetails[field] = req.body[field];
    });

    if (req.body.about) doctor.aiContent.about = req.body.about;
    if (req.body.tagline) doctor.aiContent.tagline = req.body.tagline;
    if (req.body.heroHeadline) doctor.aiContent.heroHeadline = req.body.heroHeadline;
    
    if (req.body.services) {
      doctor.aiContent.services = req.body.services.split(',').map(s => s.trim()).filter(s => s);
    }

    await doctor.save();
    if (replacedPhotoUrl) await deleteFromCloudinary(replacedPhotoUrl);
    await Promise.all(replacedSliderImages.map(oldUrl => deleteFromCloudinary(oldUrl)));
    
    const doctorResponse = doctor.toObject();
    delete doctorResponse.password;
    
    res.json({ success: true, data: doctorResponse });

  } catch (error) {
    next(error);
  }
};
